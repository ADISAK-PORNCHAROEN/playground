import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { createPostgresJobRepository } from "../../src/server/jobs/repository";
import type { AttemptId, ObjectKey, OwnerId, UpstreamId, WorkId, WorkerId } from "../../src/server/jobs/domain";

loadEnvConfig(process.cwd());

test("isolated job records enforce ownership, leases, and deletion", { skip: process.env.TEST_DATABASE_ALLOW_SCHEMA_CREATE !== "1" }, async () => {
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
    const repository = createPostgresJobRepository(pool, { schema });
    const ownerId = "synthetic-owner" as OwnerId;
    const workId = randomUUID() as WorkId;
    const attemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId, attemptId, ownerId, service: "ocr", displayName: "fixture.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "a".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    assert.equal((await repository.listOwnedWorks({ ownerId, service: "ocr" })).length, 1);
    assert.equal((await repository.findDuplicateWork({ ownerId, service: "ocr", sourceSha256: "a".repeat(64) }))?.workId, workId);
    assert.equal(await repository.findDuplicateWork({ ownerId: "other-owner" as OwnerId, service: "ocr", sourceSha256: "a".repeat(64) }), null);
    assert.equal(await repository.findDuplicateWork({ ownerId, service: "stt", sourceSha256: "a".repeat(64) }), null);
    assert.equal(await repository.getOwnedWork({ workId, ownerId: "other-owner" as OwnerId }), null);
    const claim = await repository.claimNext("worker-a" as WorkerId, 30000);
    assert.ok(claim);
    assert.equal(await repository.claimNext("worker-b" as WorkerId, 30000), null);
    assert.equal(await repository.markSubmissionStarted(claim), true);
    assert.equal(await repository.markSubmissionUnknown(claim), true);
    assert.equal((await repository.getOwnedWork({ workId, ownerId }))?.status, "submission-unknown");
    assert.equal(await repository.retryWork({ workId, ownerId, attemptId: randomUUID() as AttemptId }), false);
    assert.equal(await repository.requestDelete({ workId, ownerId: "other-owner" as OwnerId }), null);
    assert.equal((await repository.requestDelete({ workId, ownerId }))?.status, "deleting");
    assert.equal(await repository.getOwnedWork({ workId, ownerId }), null);
    assert.equal(await repository.markSubmissionUnknown(claim), false);

    const ocrRetryWorkId = randomUUID() as WorkId;
    const firstAttemptId = randomUUID() as AttemptId;
    const previousResult = { pages: [{ page_number: 1, status: "completed", original_text: "Kept from the first run" }] };
    await repository.enqueueWork({ workId: ocrRetryWorkId, attemptId: firstAttemptId, ownerId, service: "ocr", displayName: "partial.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "f".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'partially-completed', upstream_id = 'prior-upstream', result = $2::jsonb WHERE id = $1`, [firstAttemptId, JSON.stringify(previousResult)]);
    await pool.query(`UPDATE "${schema}".works SET status = 'partially-completed' WHERE id = $1`, [ocrRetryWorkId]);
    assert.deepEqual((await repository.getOwnedWork({ workId: ocrRetryWorkId, ownerId }))?.result, previousResult);
    assert.equal(await repository.retryWork({ workId: ocrRetryWorkId, ownerId, attemptId: randomUUID() as AttemptId }), true);
    const retryingWork = await repository.getOwnedWork({ workId: ocrRetryWorkId, ownerId });
    assert.equal(retryingWork?.status, "queued");
    assert.equal(retryingWork?.latestAttempt?.state, "queued");
    assert.deepEqual(retryingWork?.result, previousResult);
    assert.equal((await repository.requestDelete({ workId: ocrRetryWorkId, ownerId }))?.status, "deleting");

    const sttWorkId = randomUUID() as WorkId;
    await repository.enqueueWork({ workId: sttWorkId, attemptId: randomUUID() as AttemptId, ownerId, service: "stt", displayName: "speech.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "d".repeat(64), sourceSize: 8, contentType: "audio/wav" });
    const sttClaim = await repository.claimNext("stt-worker" as WorkerId, 30000);
    assert.ok(sttClaim);
    assert.equal(await repository.markSubmissionStarted(sttClaim), true);
    assert.equal(await repository.attachUpstreamJob(sttClaim, "a".repeat(32) as UpstreamId), true);
    assert.equal((await repository.requestDelete({ workId: sttWorkId, ownerId }))?.upstreamCleanupStatus, "pending");
    const sttAttemptCleanup = await pool.query(`SELECT upstream_cleanup_status FROM "${schema}".work_attempts WHERE work_id = $1`, [sttWorkId]);
    assert.equal(sttAttemptCleanup.rows[0].upstream_cleanup_status, "pending");

    const deletedDuringSubmitId = randomUUID() as WorkId;
    await repository.enqueueWork({ workId: deletedDuringSubmitId, attemptId: randomUUID() as AttemptId, ownerId, service: "stt", displayName: "late.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "e".repeat(64), sourceSize: 8, contentType: "audio/wav" });
    const lateClaim = await repository.claimNext("stt-late-worker" as WorkerId, 30000);
    assert.ok(lateClaim);
    assert.equal(await repository.markSubmissionStarted(lateClaim), true);
    await repository.requestDelete({ workId: deletedDuringSubmitId, ownerId });
    assert.equal(await repository.attachUpstreamJob(lateClaim, "b".repeat(32) as UpstreamId), true);
    const lateAttemptCleanup = await pool.query(`SELECT upstream_cleanup_status FROM "${schema}".work_attempts WHERE work_id = $1`, [deletedDuringSubmitId]);
    assert.equal(lateAttemptCleanup.rows[0].upstream_cleanup_status, "pending");

    const stagedWorkId = randomUUID() as WorkId;
    const staged = await repository.beginUpload({ workId: stagedWorkId, ownerId, service: "stt", displayName: "sample.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "b".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    assert.equal(await repository.getOwnedWork({ workId: stagedWorkId, ownerId }), null);
    assert.equal(await repository.completeUpload(staged, randomUUID() as AttemptId), false);
    let objectWritten = false;
    assert.equal(await repository.publishOriginalObject(staged, async () => { objectWritten = true; }), true);
    assert.equal(objectWritten, true);
    assert.equal(await repository.completeUpload(staged, randomUUID() as AttemptId), true);
    assert.equal((await repository.getOwnedWork({ workId: stagedWorkId, ownerId }))?.status, "queued");

    const abandonedWorkId = randomUUID() as WorkId;
    const abandoned = await repository.beginUpload({ workId: abandonedWorkId, ownerId, service: "stt", displayName: "abandoned.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "c".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    await pool.query(`UPDATE "${schema}".works SET staging_lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [abandonedWorkId]);
    assert.equal(await repository.publishOriginalObject(abandoned, async () => { throw new Error("stale upload ran"); }), false);
    const cleanup = await repository.claimDeletion("cleaner" as WorkerId, 30000);
    assert.ok(cleanup);
    const expired = await pool.query(`SELECT status FROM "${schema}".works WHERE id = $1`, [abandonedWorkId]);
    assert.equal(expired.rows[0].status, "deleting");
  } finally {
    if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool.end();
  }
});
