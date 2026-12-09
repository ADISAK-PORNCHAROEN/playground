import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { createPostgresJobRepository } from "../../src/server/jobs/repository";
import type { AttemptId, ObjectKey, OwnerId, UpstreamId, WorkId, WorkerId } from "../../src/server/jobs/domain";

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
  } finally {
    if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool.end();
  }
});
