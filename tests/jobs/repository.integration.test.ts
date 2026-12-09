import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { createPostgresJobRepository } from "../../src/server/jobs/repository";
import { parseOwnedWorkCursor } from "../../src/server/jobs/history-cursor";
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
    const historyMigration = await readFile("migrations/0101_owned_job_history.sql", "utf8");
    await pool.query(historyMigration.replaceAll("app.", `"${schema}".`));
    const repository = createPostgresJobRepository(pool, { schema });
    const ownerId = "synthetic-owner" as OwnerId;
    const workId = randomUUID() as WorkId;
    const attemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId, attemptId, ownerId, service: "ocr", displayName: "fixture.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "a".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    assert.equal((await repository.listOwnedWorks({ ownerId, service: "ocr" })).items.length, 1);
    assert.equal(await repository.getOwnedWork({ workId, ownerId: "other-owner" as OwnerId }), null);
    const otherOwnerUpload = await repository.beginUpload({
      workId: randomUUID() as WorkId,
      ownerId: "other-owner" as OwnerId,
      service: "ocr",
      displayName: "other-owner-copy.pdf",
      originalObjectKey: `tests/${randomUUID()}` as ObjectKey,
      sourceSha256: "a".repeat(64),
      sourceSize: 4,
      contentType: "application/pdf",
    });
    assert.equal(otherOwnerUpload.kind, "started");
    const otherServiceUpload = await repository.beginUpload({
      workId: randomUUID() as WorkId,
      ownerId,
      service: "stt",
      displayName: "same-bytes.wav",
      originalObjectKey: `tests/${randomUUID()}` as ObjectKey,
      sourceSha256: "a".repeat(64),
      sourceSize: 4,
      contentType: "audio/wav",
    });
    assert.equal(otherServiceUpload.kind, "started");
    const existingDuplicate = await repository.beginUpload({
      workId: randomUUID() as WorkId,
      ownerId,
      service: "ocr",
      displayName: "duplicate.pdf",
      originalObjectKey: `tests/${randomUUID()}` as ObjectKey,
      sourceSha256: "a".repeat(64),
      sourceSize: 4,
      contentType: "application/pdf",
    });
    assert.equal(existingDuplicate.kind, "duplicate");
    if (existingDuplicate.kind !== "duplicate") throw new Error("Expected duplicate existing work");
    assert.equal(existingDuplicate.work.workId, workId);

    const sameFingerprint = "9".repeat(64);
    const concurrentReservations = await Promise.all(Array.from({ length: 12 }, (_, index) => repository.beginUpload({
      workId: randomUUID() as WorkId,
      ownerId,
      service: "ocr",
      displayName: `concurrent-${index}.pdf`,
      originalObjectKey: `tests/${randomUUID()}` as ObjectKey,
      sourceSha256: sameFingerprint,
      sourceSize: 4,
      contentType: "application/pdf",
    })));
    assert.equal(concurrentReservations.filter((reservation) => reservation.kind === "started").length, 1);
    assert.equal(concurrentReservations.filter((reservation) => reservation.kind === "upload-in-progress").length, 11);
    const explicitConcurrentCopy = await repository.beginUpload({
      workId: randomUUID() as WorkId,
      ownerId,
      service: "ocr",
      displayName: "explicit-concurrent-copy.pdf",
      originalObjectKey: `tests/${randomUUID()}` as ObjectKey,
      sourceSha256: sameFingerprint,
      sourceSize: 4,
      contentType: "application/pdf",
      allowDuplicate: true,
    });
    assert.equal(explicitConcurrentCopy.kind, "started");

    const pagedHistoryRows = Array.from({ length: 126 }, (_, index) => [
      `00000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, "0")}`,
      ownerId,
      "ocr",
      index === 0 ? "Deep archive needle.pdf" : index === 1 ? "Budget 100% completed.pdf" : `history-${index + 1}.pdf`,
      `tests/${randomUUID()}`,
      `${(index + 1).toString(16).padStart(64, "0")}`,
      4,
      "application/pdf",
      index === 0 ? "failed" : "completed",
    ]);
    const pagedHistoryValues = pagedHistoryRows.flatMap((row) => row);
    const pagedHistoryTuples = pagedHistoryRows.map((_, index) => {
      const offset = index * 9;
      return `($${offset + 1}::uuid, $${offset + 2}::text, $${offset + 3}::text, $${offset + 4}::text,
        $${offset + 5}::text, $${offset + 6}::text, $${offset + 7}::int, $${offset + 8}::text,
        $${offset + 9}::text, transaction_timestamp())`;
    });
    await pool.query(
      `INSERT INTO "${schema}".works
        (id, owner_id, service, display_name, original_object_key, source_sha256, source_size, content_type, status, created_at)
       VALUES ${pagedHistoryTuples.join(",")}`,
      pagedHistoryValues,
    );
    await pool.query(
      `INSERT INTO "${schema}".works
        (id, owner_id, service, display_name, original_object_key, source_sha256, source_size, content_type, status)
       VALUES
        ($1, 'other-owner', 'ocr', 'Deep archive needle other owner.pdf', $2, $3, 4, 'application/pdf', 'failed'),
        ($4, $5, 'stt', 'Deep archive needle speech.wav', $6, $7, 4, 'audio/wav', 'failed')`,
      [randomUUID(), `tests/${randomUUID()}`, "f".repeat(64), randomUUID(), ownerId, `tests/${randomUUID()}`, "e".repeat(64)],
    );
    const deepSearch = await repository.listOwnedWorks({ ownerId, service: "ocr", query: "needle", status: "failed" });
    assert.deepEqual(deepSearch.items.map((item) => item.displayName), ["Deep archive needle.pdf"]);
    const literalPercentSearch = await repository.listOwnedWorks({ ownerId, service: "ocr", query: "100%", status: "completed" });
    assert.deepEqual(literalPercentSearch.items.map((item) => item.displayName), ["Budget 100% completed.pdf"]);
    const allHistoryIds = new Set<string>();
    let page = await repository.listOwnedWorks({ ownerId, service: "ocr", limit: 40 });
    for (const item of page.items) allHistoryIds.add(item.workId);
    while (page.nextCursor) {
      const cursor = parseOwnedWorkCursor(page.nextCursor);
      assert.ok(cursor);
      page = await repository.listOwnedWorks({ ownerId, service: "ocr", limit: 40, cursor });
      for (const item of page.items) allHistoryIds.add(item.workId);
    }
    assert.equal(allHistoryIds.size, 127);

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

    const expiredWorkId = randomUUID() as WorkId;
    const expiredAttemptId = randomUUID() as AttemptId;
    const originalObjectKey = `tests/${randomUUID()}` as ObjectKey;
    const sourceSha256 = "f".repeat(64);
    await repository.enqueueWork({ workId: expiredWorkId, attemptId: expiredAttemptId, ownerId, service: "ocr", displayName: "expired.pdf", originalObjectKey, sourceSha256, sourceSize: 9, contentType: "application/pdf" });
    const expiredQueueClaim = await repository.claimNext("worker-expired-submit" as WorkerId, 30000);
    assert.ok(expiredQueueClaim);
    assert.equal(await repository.markSubmissionStarted(expiredQueueClaim), true);
    assert.equal(await repository.attachUpstreamJob(expiredQueueClaim, "expired-job" as UpstreamId, new Date(Date.now() + 1000)), true);
    const expiredRunningClaim = await repository.claimNext("worker-expired-poll" as WorkerId, 30000);
    assert.ok(expiredRunningClaim);
    assert.equal(await repository.markAttemptFailed(expiredRunningClaim, "upstream-expired"), true);
    assert.equal((await repository.getOwnedWork({ workId: expiredWorkId, ownerId }))?.status, "failed");
    const retainedSource = await pool.query(`SELECT original_object_key, source_sha256, source_size FROM "${schema}".works WHERE id = $1`, [expiredWorkId]);
    assert.deepEqual(retainedSource.rows[0], { original_object_key: originalObjectKey, source_sha256: sourceSha256, source_size: "9" });
    assert.equal(await repository.retryWork({ workId: expiredWorkId, ownerId, attemptId: randomUUID() as AttemptId }), true);
    const retryClaim = await repository.claimNext("worker-expired-retry" as WorkerId, 30000);
    assert.ok(retryClaim);
    assert.equal(retryClaim.state, "queued");
    assert.equal(retryClaim.originalObjectKey, originalObjectKey);
    const ocrRetryWorkId = randomUUID() as WorkId;
    const firstAttemptId = randomUUID() as AttemptId;
    const previousResult = { pages: [{ page_number: 1, status: "completed", original_text: "Kept from the first run" }] };
    await repository.enqueueWork({ workId: ocrRetryWorkId, attemptId: firstAttemptId, ownerId, service: "ocr", displayName: "partial.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "f".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'partially-completed', upstream_id = 'prior-upstream', result = $2::jsonb WHERE id = $1`, [firstAttemptId, JSON.stringify(previousResult)]);
    await pool.query(`UPDATE "${schema}".works SET status = 'partially-completed' WHERE id = $1`, [ocrRetryWorkId]);
    assert.equal((await repository.getOwnedWork({ workId: ocrRetryWorkId, ownerId }))?.retryable, true);
    assert.deepEqual((await repository.getOwnedWork({ workId: ocrRetryWorkId, ownerId }))?.result, previousResult);
    assert.equal(await repository.retryWork({ workId: ocrRetryWorkId, ownerId, attemptId: randomUUID() as AttemptId }), true);
    const retryingWork = await repository.getOwnedWork({ workId: ocrRetryWorkId, ownerId });
    assert.equal(retryingWork?.status, "queued");
    assert.equal(retryingWork?.latestAttempt?.state, "queued");
    assert.deepEqual(retryingWork?.result, previousResult);
    assert.equal((await repository.requestDelete({ workId: ocrRetryWorkId, ownerId }))?.status, "deleting");

    const retryableFailureWorkId = randomUUID() as WorkId;
    const retryableFailureAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId: retryableFailureWorkId, attemptId: retryableFailureAttemptId, ownerId, service: "ocr", displayName: "retryable.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "7".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', failure_code = 'provider-failed' WHERE id = $1`, [retryableFailureAttemptId]);
    await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [retryableFailureWorkId]);
    assert.equal((await repository.getOwnedWork({ workId: retryableFailureWorkId, ownerId }))?.retryable, true);
    assert.equal(await repository.retryWork({ workId: retryableFailureWorkId, ownerId, attemptId: randomUUID() as AttemptId }), true);
    const retryAttempt = await pool.query(`SELECT id, attempt_no FROM "${schema}".work_attempts WHERE work_id = $1 ORDER BY attempt_no DESC LIMIT 1`, [retryableFailureWorkId]);
    assert.equal(retryAttempt.rows[0].attempt_no, 2);
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', failure_code = 'provider-failed' WHERE id = $1`, [retryAttempt.rows[0].id]);
    await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [retryableFailureWorkId]);

    const nonRetryableFailureWorkId = randomUUID() as WorkId;
    const nonRetryableFailureAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId: nonRetryableFailureWorkId, attemptId: nonRetryableFailureAttemptId, ownerId, service: "ocr", displayName: "non-retryable.pdf", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "8".repeat(64), sourceSize: 4, contentType: "application/pdf" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', failure_code = 'submission-outcome-unknown' WHERE id = $1`, [nonRetryableFailureAttemptId]);
    await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [nonRetryableFailureWorkId]);
    assert.equal((await repository.getOwnedWork({ workId: nonRetryableFailureWorkId, ownerId }))?.retryable, false);
    assert.equal(await repository.retryWork({ workId: nonRetryableFailureWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);

    const pollingWorkId = randomUUID() as WorkId;
    const pollingAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId: pollingWorkId, attemptId: pollingAttemptId, ownerId, service: "stt", displayName: "poll.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "9".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', upstream_id = 'known-upstream', failure_code = 'provider-status-unavailable', retry_count = 8 WHERE id = $1`, [pollingAttemptId]);
    await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [pollingWorkId]);
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_owner = 'other-worker', lease_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`, [pollingAttemptId]);
    assert.equal((await repository.getOwnedWork({ workId: pollingWorkId, ownerId }))?.retryable, false);
    assert.equal(await repository.retryWork({ workId: pollingWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_owner = NULL, lease_expires_at = NULL WHERE id = $1`, [pollingAttemptId]);
    assert.equal((await repository.getOwnedWork({ workId: pollingWorkId, ownerId }))?.retryable, true);
    assert.equal(await repository.retryWork({ workId: pollingWorkId, ownerId: "another-owner" as OwnerId, attemptId: randomUUID() as AttemptId }), false);
    const pollingRetries = await Promise.all([1, 2].map(() => repository.retryWork({ workId: pollingWorkId, ownerId, attemptId: randomUUID() as AttemptId })));
    assert.deepEqual(pollingRetries.sort(), [false, true]);
    const resumed = await pool.query(`SELECT id, state, upstream_id, retry_count, failure_code FROM "${schema}".work_attempts WHERE work_id = $1`, [pollingWorkId]);
    assert.deepEqual(resumed.rows, [{ id: pollingAttemptId, state: "running", upstream_id: "known-upstream", retry_count: 0, failure_code: null }]);
    await pool.query(`UPDATE "${schema}".work_attempts SET lease_owner = 'current-worker', lease_generation = 2, lease_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`, [pollingAttemptId]);
    const stalePoll = { ...retryClaim, workId: pollingWorkId, attemptId: pollingAttemptId, state: "running" as const, upstreamId: "known-upstream" as UpstreamId, upstreamExpiresAt: null, lease: { workerId: "stale-worker" as WorkerId, generation: BigInt(1), expiresAt: new Date(Date.now() + 60_000) } };
    assert.equal(await repository.recordTransientFailure(stalePoll, "provider-status-unavailable", 8, 0), false);

    const exhaustedWorkId = randomUUID() as WorkId;
    const exhaustedAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId: exhaustedWorkId, attemptId: exhaustedAttemptId, ownerId, service: "stt", displayName: "exhausted.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "a".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'running', upstream_id = 'retained-job', lease_owner = 'poll-worker', lease_generation = 1, lease_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`, [exhaustedAttemptId]);
    await pool.query(`UPDATE "${schema}".works SET status = 'running' WHERE id = $1`, [exhaustedWorkId]);
    const validPoll = { ...retryClaim, workId: exhaustedWorkId, attemptId: exhaustedAttemptId, state: "running" as const, upstreamId: "retained-job" as UpstreamId, upstreamExpiresAt: null, lease: { workerId: "poll-worker" as WorkerId, generation: BigInt(1), expiresAt: new Date(Date.now() + 60_000) } };
    assert.equal(await repository.recordTransientFailure(validPoll, "provider-status-unavailable", 1, 0), true);
    assert.equal((await repository.getOwnedWork({ workId: exhaustedWorkId, ownerId }))?.status, "failed");
    assert.equal(await repository.retryWork({ workId: exhaustedWorkId, ownerId, attemptId: randomUUID() as AttemptId }), true);
    const resumedClaim = await repository.claimNext("resumed-poll" as WorkerId, 30000);
    assert.ok(resumedClaim);
    assert.equal(resumedClaim.workId, exhaustedWorkId);
    assert.equal(resumedClaim.state, "running");
    if (resumedClaim.state !== "running") throw new Error("Expected polling claim");
    assert.equal(resumedClaim.upstreamId, "retained-job");
    await repository.requestDelete({ workId: exhaustedWorkId, ownerId });
    assert.equal(await repository.recordTransientFailure(resumedClaim, "provider-status-unavailable", 8, 0), false);

    const racingWorkId = randomUUID() as WorkId;
    const racingAttemptId = randomUUID() as AttemptId;
    await repository.enqueueWork({ workId: racingWorkId, attemptId: racingAttemptId, ownerId, service: "stt", displayName: "race.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "b".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', upstream_id = 'race-job', failure_code = 'provider-status-unavailable' WHERE id = $1`, [racingAttemptId]);
    await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [racingWorkId]);
    const [deleted] = await Promise.all([repository.requestDelete({ workId: racingWorkId, ownerId }), repository.retryWork({ workId: racingWorkId, ownerId, attemptId: randomUUID() as AttemptId })]);
    assert.ok(deleted);
    assert.equal(await repository.getOwnedWork({ workId: racingWorkId, ownerId }), null);
    assert.equal(await repository.retryWork({ workId: racingWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);

    for (const order of ["delete-first", "resume-first"] as const) {
      const workId = randomUUID() as WorkId;
      const attemptId = randomUUID() as AttemptId;
      await repository.enqueueWork({ workId, attemptId, ownerId, service: "stt", displayName: `${order}.wav`, originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "c".repeat(64), sourceSize: 4, contentType: "audio/wav" });
      await pool.query(`UPDATE "${schema}".work_attempts SET state = 'failed', upstream_id = 'ordered-job', failure_code = 'provider-status-unavailable' WHERE id = $1`, [attemptId]);
      await pool.query(`UPDATE "${schema}".works SET status = 'failed' WHERE id = $1`, [workId]);
      if (order === "resume-first") {
        assert.equal(await repository.retryWork({ workId, ownerId, attemptId: randomUUID() as AttemptId }), true);
        assert.equal((await repository.getOwnedWork({ workId, ownerId }))?.latestAttempt?.upstreamId, "ordered-job");
      }
      assert.ok(await repository.requestDelete({ workId, ownerId }));
      assert.equal(await repository.retryWork({ workId, ownerId, attemptId: randomUUID() as AttemptId }), false);
      assert.equal(await repository.getOwnedWork({ workId, ownerId }), null);
    }
    await repository.requestDelete({ workId: pollingWorkId, ownerId });
    assert.equal(await repository.retryWork({ workId: pollingWorkId, ownerId, attemptId: randomUUID() as AttemptId }), false);
    assert.equal(await repository.recordTransientFailure(stalePoll, "provider-status-unavailable", 8, 0), false);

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
    const stagedReservation = await repository.beginUpload({ workId: stagedWorkId, ownerId, service: "stt", displayName: "sample.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "b".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    assert.equal(stagedReservation.kind, "started");
    if (stagedReservation.kind !== "started") throw new Error("Expected a new upload reservation");
    const staged = stagedReservation.stage;
    assert.equal(await repository.getOwnedWork({ workId: stagedWorkId, ownerId }), null);
    assert.equal(await repository.completeUpload(staged, randomUUID() as AttemptId), false);
    let objectWritten = false;
    assert.equal(await repository.publishOriginalObject(staged, async () => { objectWritten = true; }), true);
    assert.equal(objectWritten, true);
    assert.equal(await repository.completeUpload(staged, randomUUID() as AttemptId), true);
    assert.equal((await repository.getOwnedWork({ workId: stagedWorkId, ownerId }))?.status, "queued");

    const abandonedWorkId = randomUUID() as WorkId;
    const abandonedReservation = await repository.beginUpload({ workId: abandonedWorkId, ownerId, service: "stt", displayName: "abandoned.wav", originalObjectKey: `tests/${randomUUID()}` as ObjectKey, sourceSha256: "c".repeat(64), sourceSize: 4, contentType: "audio/wav" });
    assert.equal(abandonedReservation.kind, "started");
    if (abandonedReservation.kind !== "started") throw new Error("Expected a new upload reservation");
    const abandoned = abandonedReservation.stage;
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
