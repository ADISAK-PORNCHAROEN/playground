import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { createPostgresJobRepository } from "../../src/server/jobs/repository";
import type { AttemptId, ClaimedAttempt, ObjectKey, OwnerId, UpstreamId, WorkId, WorkerId } from "../../src/server/jobs/domain";
import type { ObjectStore } from "../../src/server/storage/minio";
import type { OcrIntegration, SttIntegration } from "../../src/server/integrations/jobs";
import { createWorker } from "../../src/worker/runner";

loadEnvConfig(process.cwd());

test("worker restarts recover expired leases without resubmitting uncertain work", { skip: process.env.TEST_DATABASE_ALLOW_SCHEMA_CREATE !== "1" }, async () => {
  const raw = process.env.TEST_DATABASE_URL ?? "";
  let base: URL;
  let connection: URL;
  try {
    base = new URL(process.env.DATABASE_URL ?? "");
    connection = new URL(raw.includes("://") ? raw : `postgresql://${raw}`);
  } catch {
    throw new Error("Test database connection settings are invalid");
  }
  if (!connection.username) {
    connection.username = base.username;
    connection.password = base.password;
  }
  const pool = new Pool({ connectionString: connection.toString(), connectionTimeoutMillis: 5000 });
  const schema = `playground_e2e_${randomBytes(8).toString("hex")}`;
  let created = false;
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const migration = await readFile("migrations/0100_durable_jobs.sql", "utf8");
    await pool.query(migration.replace("CREATE SCHEMA IF NOT EXISTS app;", "").replaceAll("app.", `"${schema}".`));
    const historyMigration = await readFile("migrations/0101_owned_job_history.sql", "utf8");
    await pool.query(historyMigration.replaceAll("app.", `"${schema}".`));
    const repository = createPostgresJobRepository(pool, { schema });
    const ownerId = "worker-recovery-fixture" as OwnerId;

    const uncertainWorkId = randomUUID() as WorkId;
    const uncertainAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({
      workId: uncertainWorkId,
      attemptId: uncertainAttemptId,
      ownerId,
      service: "ocr",
      displayName: "uncertain.pdf",
      originalObjectKey: `test/${randomUUID()}` as ObjectKey,
      sourceSha256: "a".repeat(64),
      sourceSize: 4,
      contentType: "application/pdf",
    });
    const uncertain = await repository.claimNext("worker-before-crash" as WorkerId, 30_000);
    assert.ok(uncertain);
    assert.equal(await repository.markSubmissionStarted(uncertain), true);
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [uncertainAttemptId]);
    assert.equal(await repository.claimNext("worker-after-restart" as WorkerId, 30_000), null);
    assert.equal((await repository.getOwnedWork({ workId: uncertainWorkId, ownerId }))?.status, "submission-unknown");
    assert.equal(await repository.retryWork({ workId: uncertainWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);

    const uncertainSttWorkId = randomUUID() as WorkId;
    const uncertainSttAttemptId = randomUUID() as AttemptId;
    const uncertainSttObjectKey = `test/${randomUUID()}` as ObjectKey;
    await repository.enqueueWork({
      workId: uncertainSttWorkId,
      attemptId: uncertainSttAttemptId,
      ownerId,
      service: "stt",
      displayName: "uncertain.wav",
      originalObjectKey: uncertainSttObjectKey,
      sourceSha256: "c".repeat(64),
      sourceSize: 4,
      contentType: "audio/wav",
    });
    const uncertainStt = await repository.claimNext("stt-before-crash" as WorkerId, 30_000);
    assert.ok(uncertainStt);
    assert.equal(uncertainStt.service, "stt");
    assert.equal(await repository.markSubmissionStarted(uncertainStt), true);
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [uncertainSttAttemptId]);
    assert.equal(await repository.claimNext("stt-after-restart" as WorkerId, 30_000), null);
    assert.equal((await repository.getOwnedWork({ workId: uncertainSttWorkId, ownerId }))?.status, "submission-unknown");
    assert.equal(await repository.retryWork({ workId: uncertainSttWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);

    const runningWorkId = randomUUID() as WorkId;
    const runningAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({
      workId: runningWorkId,
      attemptId: runningAttemptId,
      ownerId,
      service: "ocr",
      displayName: "running.pdf",
      originalObjectKey: `test/${randomUUID()}` as ObjectKey,
      sourceSha256: "b".repeat(64),
      sourceSize: 4,
      contentType: "application/pdf",
    });
    const runningQueueClaim = await repository.claimNext("worker-submit" as WorkerId, 30_000);
    assert.ok(runningQueueClaim);
    assert.equal(await repository.markSubmissionStarted(runningQueueClaim), true);
    assert.equal(await repository.attachUpstreamJob(runningQueueClaim, "ocr-running" as UpstreamId, new Date(Date.now() + 60_000)), true);
    const runningClaim = await repository.claimNext("worker-running-before-crash" as WorkerId, 30_000);
    assert.ok(runningClaim);
    assert.equal(runningClaim.state, "running");
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [runningAttemptId]);
    const runningRecovery = await repository.claimNext("worker-running-after-restart" as WorkerId, 30_000);
    assert.ok(runningRecovery);
    assert.equal(runningRecovery.state, "running");
    assert.equal(runningRecovery.attemptId, runningAttemptId);
    assert.ok(runningRecovery.lease.generation > runningClaim.lease.generation);

    assert.equal(await repository.markCapturing(runningRecovery), true);
    const captureClaim = await repository.claimNext("worker-capture-before-crash" as WorkerId, 30_000);
    assert.ok(captureClaim);
    assert.equal(captureClaim.state, "capturing");
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [runningAttemptId]);
    const captureRecovery = await repository.claimNext("worker-capture-after-restart" as WorkerId, 30_000);
    assert.ok(captureRecovery);
    assert.equal(captureRecovery.state, "capturing");
    assert.equal(captureRecovery.attemptId, runningAttemptId);
    assert.ok(captureRecovery.lease.generation > captureClaim.lease.generation);
    assert.equal(await repository.completeAttempt(captureRecovery, "completed", { pages: [] }), true);

    const runningSttWorkId = randomUUID() as WorkId;
    const runningSttAttemptId = randomUUID() as AttemptId;
    const runningSttObjectKey = `test/${randomUUID()}` as ObjectKey;
    await repository.enqueueWork({
      workId: runningSttWorkId,
      attemptId: runningSttAttemptId,
      ownerId,
      service: "stt",
      displayName: "running.wav",
      originalObjectKey: runningSttObjectKey,
      sourceSha256: "d".repeat(64),
      sourceSize: 4,
      contentType: "audio/wav",
    });
    const runningSttQueueClaim = await repository.claimNext("stt-submit" as WorkerId, 30_000);
    assert.ok(runningSttQueueClaim);
    assert.equal(runningSttQueueClaim.service, "stt");
    assert.equal(await repository.markSubmissionStarted(runningSttQueueClaim), true);
    assert.equal(await repository.attachUpstreamJob(runningSttQueueClaim, "stt-running" as UpstreamId), true);
    const runningSttClaim = await repository.claimNext("stt-running-before-crash" as WorkerId, 30_000);
    assert.ok(runningSttClaim);
    assert.equal(runningSttClaim.service, "stt");
    assert.equal(runningSttClaim.state, "running");
    const restartedClaims: ClaimedAttempt[] = [];
    const providerCalls = { submit: 0, status: 0, result: 0 };
    const recoveredRepository = {
      ...repository,
      async claimNext(workerId: WorkerId, leaseMs: number) {
        const claim = await repository.claimNext(workerId, leaseMs);
        if (claim?.workId === runningSttWorkId) restartedClaims.push(claim);
        return claim;
      },
    };
    const objects: ObjectStore = {
      async get() { return null; },
      async put() {},
      async delete() { return { physicallyDeleted: true }; },
    };
    const ocr: OcrIntegration = {
      async capabilities() { return { supportedMediaTypes: [], maxUploadBytes: 1, jobTtlSeconds: 1 }; },
      async submit() { throw new Error("STT recovery must not submit OCR work"); },
      async status() { throw new Error("STT recovery must not poll OCR work"); },
      async pages() { throw new Error("STT recovery must not capture OCR work"); },
      async pageImage() { throw new Error("STT recovery must not fetch OCR images"); },
      async delete() {},
    };
    const stt: SttIntegration = {
      async submit() { providerCalls.submit += 1; return "unexpected" as UpstreamId; },
      async status(upstreamId) {
        providerCalls.status += 1;
        assert.equal(upstreamId, "stt-running" as UpstreamId);
        return { status: "succeeded" };
      },
      async result(upstreamId) {
        providerCalls.result += 1;
        assert.equal(upstreamId, "stt-running" as UpstreamId);
        return { segments: [{ text: "synthetic transcript" }] };
      },
    };
    const makeWorker = (workerId: WorkerId) => createWorker({
      repository: recoveredRepository,
      objects,
      ocr,
      stt,
      workerId,
      leaseMs: 30_000,
      cleanupLeaseMs: 30_000,
      pollIntervalMs: 100,
      idleIntervalMs: 10,
    });

    await pool.query(`UPDATE "${schema}".work_attempts SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [runningSttAttemptId]);
    assert.equal(await makeWorker("stt-running-after-restart" as WorkerId).runOnce(), "processed");
    assert.equal(await makeWorker("stt-capture-after-restart" as WorkerId).runOnce(), "processed");
    assert.equal(restartedClaims[0]?.service, "stt");
    assert.equal(restartedClaims[0]?.state, "running");
    assert.equal(restartedClaims[0]?.attemptId, runningSttAttemptId);
    assert.equal(restartedClaims[0]?.originalObjectKey, runningSttObjectKey);
    assert.ok((restartedClaims[0]?.lease.generation ?? BigInt(0)) > runningSttClaim.lease.generation);
    assert.equal(restartedClaims[1]?.service, "stt");
    assert.equal(restartedClaims[1]?.state, "capturing");
    assert.equal(restartedClaims[1]?.attemptId, runningSttAttemptId);
    assert.deepEqual(providerCalls, { submit: 0, status: 1, result: 1 });
    assert.equal((await repository.getOwnedWork({ workId: runningSttWorkId, ownerId }))?.status, "completed");
    assert.deepEqual((await repository.getOwnedWork({ workId: runningSttWorkId, ownerId }))?.latestAttempt?.result, { segments: [{ text: "synthetic transcript" }] });

    const retryWorkId = randomUUID() as WorkId;
    const retryAttemptId = randomUUID() as AttemptId;
    const retryObjectKey = `test/${randomUUID()}` as ObjectKey;
    await repository.enqueueWork({
      workId: retryWorkId,
      attemptId: retryAttemptId,
      ownerId,
      service: "stt",
      displayName: "retry.wav",
      originalObjectKey: retryObjectKey,
      sourceSha256: "e".repeat(64),
      sourceSize: 4,
      contentType: "audio/wav",
    });
    const failedSttClaim = await repository.claimNext("stt-fail" as WorkerId, 30_000);
    assert.ok(failedSttClaim);
    assert.equal(failedSttClaim.workId, retryWorkId);
    assert.equal(await repository.markSubmissionStarted(failedSttClaim), true);
    assert.equal(await repository.markSubmissionRejected(failedSttClaim, "provider-rejected"), true);
    assert.equal((await repository.getOwnedWork({ workId: retryWorkId, ownerId }))?.status, "failed");
    const retriedAttemptId = randomUUID() as AttemptId;
    assert.equal(await repository.retryWork({ workId: retryWorkId, ownerId, attemptId: retriedAttemptId }), true);
    assert.equal(await repository.retryWork({ workId: retryWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);
    const retriedSttClaim = await repository.claimNext("stt-retry" as WorkerId, 30_000);
    assert.ok(retriedSttClaim);
    assert.equal(retriedSttClaim.workId, retryWorkId);
    assert.equal(retriedSttClaim.attemptId, retriedAttemptId);
    assert.equal(retriedSttClaim.attemptNo, 2);
    assert.equal(retriedSttClaim.originalObjectKey, retryObjectKey);
  } finally {
    if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool.end();
  }
});
