import { randomUUID } from "node:crypto";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import type { AttemptId, AttemptState, ClaimedAttempt, JobService, Lease, ObjectKey, UpstreamId, WorkId, WorkerId } from "./domain";
import { encodeOwnedWorkCursor } from "./history-cursor";
import type { BeginUploadInput, BeginUploadResult, ClaimedDeletion, ClaimedDeletionAttempt, CleanupStatus, DeleteReceipt, EnqueueWorkInput, JobRepository, OwnedWork, RepositoryOptions, StorageCleanupStatus, UpstreamCleanupStatus } from "./repository-types";

type Queryable = Pick<Pool, "query">;
type SqlRow = QueryResultRow & Record<string, unknown>;

function schemaPrefix(value: string | undefined): string {
  const schema = value ?? "app";
  if (schema !== "app" && !/^playground_e2e_[a-f0-9]{16}$/.test(schema)) {
    throw new Error("Database schema must be app or a generated playground_e2e_<16 hex> schema");
  }
  return `"${schema}"`;
}

function date(value: unknown, field: string): Date {
  if (!(value instanceof Date) || !Number.isFinite(value.valueOf())) throw new Error(`Invalid database value for ${field}`);
  return value;
}

function maybeDate(value: unknown, field: string): Date | null {
  return value === null ? null : date(value, field);
}

function integer(value: unknown, field: string): number {
  const result = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error(`Invalid database value for ${field}`);
  return result;
}

function id<Value extends string>(value: unknown, field: string): Value {
  if (typeof value !== "string" || !value) throw new Error(`Invalid database value for ${field}`);
  return value as Value;
}

function state(value: unknown): AttemptState {
  if (value === "queued" || value === "submitting" || value === "submission-unknown" || value === "running" || value === "capturing" || value === "completed" || value === "partially-completed" || value === "failed") return value;
  throw new Error("Invalid database attempt state");
}

function service(value: unknown): JobService {
  if (value === "ocr" || value === "stt") return value;
  throw new Error("Invalid database job service");
}

const RETRYABLE_FAILURE_CODES = new Set<string>([
  "provider-failed",
  "provider-rejected",
  "upstream-expired",
  "capture-unavailable",
  "provider-unavailable-before-submit",
]);

function attemptClaim(row: SqlRow): ClaimedAttempt {
  const base = {
    workId: id<WorkId>(row.work_id, "work_id"),
    attemptId: id<AttemptId>(row.attempt_id, "attempt_id"),
    attemptNo: integer(row.attempt_no, "attempt_no"),
    service: service(row.service),
    retryCount: integer(row.retry_count, "retry_count"),
    displayName: id<string>(row.display_name, "display_name"),
    originalObjectKey: id<ObjectKey>(row.original_object_key, "original_object_key"),
    sourceSha256: id<string>(row.source_sha256, "source_sha256"),
    contentType: id<string>(row.content_type, "content_type"),
    sourceSize: integer(row.source_size, "source_size"),
    lease: {
      workerId: id<WorkerId>(row.lease_owner, "lease_owner"),
      generation: BigInt(String(row.lease_generation)),
      expiresAt: date(row.lease_expires_at, "lease_expires_at"),
    } satisfies Lease,
  };
  const currentState = state(row.state);
  if (currentState === "queued") return { ...base, state: currentState };
  if (currentState === "running" || currentState === "capturing") {
    return {
      ...base,
      state: currentState,
      upstreamId: id<UpstreamId>(row.upstream_id, "upstream_id"),
      upstreamExpiresAt: maybeDate(row.upstream_expires_at, "upstream_expires_at"),
    };
  }
  throw new Error("Database returned an attempt that cannot be claimed");
}

function jsonKeys(value: unknown): ObjectKey[] {
  if (!Array.isArray(value) || !value.every((key) => typeof key === "string" && key.length > 0)) throw new Error("Invalid result object manifest");
  return value as ObjectKey[];
}

function cleanupStatus(value: unknown): CleanupStatus {
  if (value === "not-requested" || value === "pending" || value === "confirmed" || value === "unsupported" || value === "unknown" || value === "failed") return value;
  throw new Error("Invalid upstream cleanup state");
}

function storageCleanupStatus(value: unknown): StorageCleanupStatus {
  if (value === "not-requested" || value === "pending" || value === "unconfirmed" || value === "confirmed") return value;
  throw new Error("Invalid storage cleanup state");
}

function ownedWork(row: SqlRow): OwnedWork {
  const workService = service(row.service);
  const attemptIdValue = row.attempt_id;
  const attemptState = row.attempt_state;
  const hasActiveLease = row.attempt_lease_expires_at instanceof Date && row.attempt_lease_expires_at > new Date();
  const retryableFailure = row.status === "failed" && attemptState === "failed" &&
    (RETRYABLE_FAILURE_CODES.has(String(row.failure_code)) || (row.failure_code === "provider-status-unavailable" && typeof row.upstream_id === "string" && row.upstream_id.length > 0)) && !hasActiveLease;
  const retryablePartialOcr = workService === "ocr" && row.status === "partially-completed" &&
    attemptState === "partially-completed" && !hasActiveLease;
  const latestAttempt = attemptIdValue === null ? null : {
    attemptId: id<AttemptId>(attemptIdValue, "attempt_id"),
    attemptNo: integer(row.attempt_no, "attempt_no"),
    state: state(row.attempt_state),
    upstreamId: row.upstream_id === null ? null : id<UpstreamId>(row.upstream_id, "upstream_id"),
    expiresAt: maybeDate(row.upstream_expires_at, "upstream_expires_at"),
    retryCount: integer(row.retry_count, "retry_count"),
    failureCode: typeof row.failure_code === "string" ? row.failure_code : null,
    result: row.attempt_result ?? null,
    updatedAt: date(row.attempt_updated_at, "attempt_updated_at"),
  };
  const workStatus = row.status;
  if (typeof workStatus !== "string" || !["queued", "submitting", "submission-unknown", "running", "capturing", "completed", "partially-completed", "failed"].includes(workStatus)) {
    throw new Error("Invalid active work status");
  }
  return {
    workId: id<WorkId>(row.id, "id"),
    service: workService,
    displayName: id<string>(row.display_name, "display_name"),
    status: workStatus as AttemptState,
    sourceSize: integer(row.source_size, "source_size"),
    contentType: id<string>(row.content_type, "content_type"),
    createdAt: date(row.created_at, "created_at"),
    updatedAt: date(row.updated_at, "updated_at"),
    latestAttempt,
    result: row.work_result ?? null,
    retryable: retryableFailure || retryablePartialOcr,
  };
}

async function transaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function createPostgresJobRepository(pool: Pool, options: RepositoryOptions = {}): JobRepository {
  const s = schemaPrefix(options.schema);

  const updateWorkStatus = async (client: Queryable, workId: WorkId, status: AttemptState): Promise<void> => {
    await client.query(
      `UPDATE ${s}.works SET status = $2, updated_at = clock_timestamp() WHERE id = $1 AND deleted_at IS NULL`,
      [workId, status],
    );
  };

  const leaseWhere = `a.id = $1 AND a.lease_owner = $2 AND a.lease_generation = $3 AND a.lease_expires_at > clock_timestamp()`;
  const cleanupLeaseWhere = `w.id = $1 AND w.cleanup_lease_owner = $2 AND w.cleanup_fence = $3 AND w.cleanup_lease_expires_at > clock_timestamp()`;
  const lockWork = async (client: Queryable, workId: WorkId, includeDeleted = false): Promise<SqlRow | null> => {
    const result = await client.query<SqlRow>(
      `SELECT id, deleted_at, service FROM ${s}.works WHERE id = $1 ${includeDeleted ? "" : "AND deleted_at IS NULL"} FOR SHARE`,
      [workId],
    );
    return result.rows[0] ?? null;
  };

  return {
    async beginUpload(input: BeginUploadInput, leaseMs = 5 * 60_000): Promise<BeginUploadResult> {
      if (!/^[a-f0-9]{64}$/.test(input.sourceSha256) || !Number.isSafeInteger(input.sourceSize) || input.sourceSize < 1) throw new Error("Invalid uploaded file metadata");
      if (!Number.isSafeInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 10 * 60_000) throw new Error("Invalid upload stage lease duration");
      const uploadOwner = randomUUID() as WorkerId;
      return transaction(pool, async (client) => {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
          [JSON.stringify([input.ownerId, input.service, input.sourceSha256])],
        );

        if (!input.allowDuplicate) {
          const uploading = await client.query(
            `SELECT id FROM ${s}.works WHERE owner_id = $1 AND service = $2 AND source_sha256 = $3
               AND deleted_at IS NULL AND status = 'staging' AND staging_lease_expires_at > clock_timestamp()
             ORDER BY created_at DESC LIMIT 1`,
            [input.ownerId, input.service, input.sourceSha256],
          );
          if (uploading.rowCount) return { kind: "upload-in-progress" };

          const duplicate = await client.query<SqlRow>(
            `SELECT ${ownedWorkColumns}
             FROM ${s}.works w
             LEFT JOIN LATERAL (
               SELECT a.id, a.attempt_no, a.state, a.upstream_id, a.upstream_expires_at, a.retry_count,
                 a.failure_code, a.lease_expires_at, a.result, a.updated_at
               FROM ${s}.work_attempts a WHERE a.work_id = w.id ORDER BY a.attempt_no DESC LIMIT 1
             ) a ON true
             LEFT JOIN LATERAL (
               SELECT a.result FROM ${s}.work_attempts a
               WHERE a.work_id = w.id AND a.result IS NOT NULL ORDER BY a.attempt_no DESC LIMIT 1
             ) retained ON true
             WHERE w.owner_id = $1 AND w.service = $2 AND w.source_sha256 = $3
               AND w.deleted_at IS NULL AND w.status <> 'staging'
             ORDER BY w.created_at DESC LIMIT 1`,
            [input.ownerId, input.service, input.sourceSha256],
          );
          if (duplicate.rows[0]) return { kind: "duplicate", work: ownedWork(duplicate.rows[0]) };
        }

        const result = await client.query<SqlRow>(
          `INSERT INTO ${s}.works (id, owner_id, service, display_name, original_object_key, source_sha256, source_size, content_type,
             status, staging_lease_owner, staging_lease_expires_at, staging_fence)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'staging', $9,
             clock_timestamp() + ($10::double precision * interval '1 millisecond'), 1)
           RETURNING staging_fence, staging_lease_expires_at`,
          [input.workId, input.ownerId, input.service, input.displayName, input.originalObjectKey, input.sourceSha256, input.sourceSize, input.contentType, uploadOwner, leaseMs],
        );
        return {
          kind: "started",
          stage: {
            workId: input.workId,
            ownerId: input.ownerId,
            originalObjectKey: input.originalObjectKey,
            lease: {
              workerId: uploadOwner,
              generation: BigInt(String(result.rows[0].staging_fence)),
              expiresAt: date(result.rows[0].staging_lease_expires_at, "staging_lease_expires_at"),
            },
          },
        };
      });
    },

    async publishOriginalObject(stage, write) {
      return transaction(pool, async (client) => {
        const eligible = await client.query(
          `SELECT id FROM ${s}.works WHERE id = $1 AND owner_id = $2 AND status = 'staging'
             AND original_object_key = $3 AND staging_lease_owner = $4 AND staging_fence = $5
             AND staging_lease_expires_at > clock_timestamp()
           FOR SHARE`,
          [stage.workId, stage.ownerId, stage.originalObjectKey, stage.lease.workerId, stage.lease.generation.toString()],
        );
        if (!eligible.rowCount) return false;
        await write();
        const ready = await client.query(
          `UPDATE ${s}.works SET original_object_ready_at = clock_timestamp(), updated_at = clock_timestamp()
           WHERE id = $1 AND owner_id = $2 AND status = 'staging' AND staging_lease_owner = $3
             AND staging_fence = $4 AND staging_lease_expires_at > clock_timestamp()`,
          [stage.workId, stage.ownerId, stage.lease.workerId, stage.lease.generation.toString()],
        );
        return Boolean(ready.rowCount);
      });
    },

    async completeUpload(stage, attemptId) {
      return transaction(pool, async (client) => {
        const staged = await client.query(
          `SELECT id FROM ${s}.works WHERE id = $1 AND owner_id = $2 AND status = 'staging'
             AND original_object_ready_at IS NOT NULL AND staging_lease_owner = $3 AND staging_fence = $4
             AND staging_lease_expires_at > clock_timestamp()
           FOR UPDATE`,
          [stage.workId, stage.ownerId, stage.lease.workerId, stage.lease.generation.toString()],
        );
        if (!staged.rowCount) return false;
        await client.query(
          `INSERT INTO ${s}.work_attempts (id, work_id, attempt_no, state) VALUES ($1, $2, 1, 'queued')`,
          [attemptId, stage.workId],
        );
        await client.query(
          `UPDATE ${s}.works SET status = 'queued', staging_lease_owner = NULL, staging_lease_expires_at = NULL,
             updated_at = clock_timestamp() WHERE id = $1`,
          [stage.workId],
        );
        return true;
      });
    },

    async abandonUpload(stage) {
      const result = await pool.query(
        `UPDATE ${s}.works SET status = 'deleting', deleted_at = clock_timestamp(), display_name = NULL,
           source_sha256 = NULL, source_size = NULL, content_type = NULL, staging_lease_owner = NULL,
           staging_lease_expires_at = NULL, storage_cleanup_status = 'pending', upstream_cleanup_status = 'confirmed',
           cleanup_next_run_at = clock_timestamp(), updated_at = clock_timestamp()
         WHERE id = $1 AND owner_id = $2 AND status = 'staging' AND staging_lease_owner = $3
           AND staging_fence = $4 AND staging_lease_expires_at > clock_timestamp()`,
        [stage.workId, stage.ownerId, stage.lease.workerId, stage.lease.generation.toString()],
      );
      return Boolean(result.rowCount);
    },

    async enqueueWork(input: EnqueueWorkInput) {
      if (!/^[a-f0-9]{64}$/.test(input.sourceSha256) || !Number.isSafeInteger(input.sourceSize) || input.sourceSize < 1) throw new Error("Invalid uploaded file metadata");
      await transaction(pool, async (client) => {
        await client.query(
          `INSERT INTO ${s}.works (id, owner_id, service, display_name, original_object_key, source_sha256, source_size, content_type, original_object_ready_at, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, clock_timestamp(), 'queued')`,
          [input.workId, input.ownerId, input.service, input.displayName, input.originalObjectKey, input.sourceSha256, input.sourceSize, input.contentType],
        );
        await client.query(
          `INSERT INTO ${s}.work_attempts (id, work_id, attempt_no, state) VALUES ($1, $2, 1, 'queued')`,
          [input.attemptId, input.workId],
        );
      });
    },

    async retryWork({ workId, attemptId, ownerId }) {
      return transaction(pool, async (client) => {
        const work = await client.query<SqlRow>(
          `SELECT id, status, service FROM ${s}.works WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL FOR UPDATE`,
          [workId, ownerId],
        );
        if (!work.rowCount) return false;
        const workService = service(work.rows[0].service);
        const canRetryPartialOcr = workService === "ocr" && work.rows[0].status === "partially-completed";
        if (work.rows[0].status !== "failed" && !canRetryPartialOcr) return false;
        const previous = await client.query<SqlRow>(
          `SELECT id, attempt_no, state, failure_code, upstream_id, lease_expires_at FROM ${s}.work_attempts WHERE work_id = $1 ORDER BY attempt_no DESC LIMIT 1`,
          [workId],
        );
        const last = previous.rows[0];
        const canResumePolling = last?.state === "failed" && last.failure_code === "provider-status-unavailable" && typeof last.upstream_id === "string" && last.upstream_id.length > 0;
        const retryableFailure = last?.state === "failed" && RETRYABLE_FAILURE_CODES.has(String(last.failure_code));
        if (!last || (!retryableFailure && !canResumePolling && !(canRetryPartialOcr && last.state === "partially-completed")) || (last.lease_expires_at instanceof Date && last.lease_expires_at > new Date())) return false;
        if (canResumePolling) {
          await client.query(`UPDATE ${s}.work_attempts SET state = 'running', retry_count = 0, failure_code = NULL, next_run_at = clock_timestamp(), lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp() WHERE id = $1`, [last.id]);
          await client.query(`UPDATE ${s}.works SET status = 'running', updated_at = clock_timestamp() WHERE id = $1 AND deleted_at IS NULL`, [workId]);
          return true;
        }
        const attemptNo = integer(last.attempt_no, "attempt_no") + 1;
        await client.query(
          `INSERT INTO ${s}.work_attempts (id, work_id, attempt_no, state) VALUES ($1, $2, $3, 'queued')`,
          [attemptId, workId, attemptNo],
        );
        await client.query(
          `UPDATE ${s}.works SET status = 'queued', updated_at = clock_timestamp() WHERE id = $1 AND deleted_at IS NULL`,
          [workId],
        );
        return true;
      });
    },

    async getOwnedWork({ workId, ownerId }) {
      const result = await pool.query<SqlRow>(
        `SELECT ${ownedWorkColumns}
         FROM ${s}.works w
         LEFT JOIN LATERAL (
           SELECT a.id, a.attempt_no, a.state, a.upstream_id, a.upstream_expires_at, a.retry_count, a.failure_code, a.lease_expires_at, a.result, a.updated_at
           FROM ${s}.work_attempts a WHERE a.work_id = w.id ORDER BY a.attempt_no DESC LIMIT 1
         ) a ON true
         LEFT JOIN LATERAL (
           SELECT a.result FROM ${s}.work_attempts a
           WHERE a.work_id = w.id AND a.result IS NOT NULL ORDER BY a.attempt_no DESC LIMIT 1
         ) retained ON true
         WHERE w.id = $1 AND w.owner_id = $2 AND w.deleted_at IS NULL AND w.status <> 'staging'`,
        [workId, ownerId],
      );
      return result.rows[0] ? ownedWork(result.rows[0]) : null;
    },

    async listOwnedWorks({ ownerId, service: jobService, query = "", status, limit = 50, cursor }) {
      const safeLimit = integer(limit, "limit");
      if (safeLimit < 1 || safeLimit > 100) throw new Error("History page size must be from 1 to 100");
      if (query.length > 100) throw new Error("History search is too long");
      const conditions = ["w.owner_id = $1", "w.service = $2", "w.deleted_at IS NULL", "w.status <> 'staging'"];
      const values: unknown[] = [ownerId, jobService];
      if (query.trim()) {
        const escaped = query.trim().replaceAll("!", "!!").replaceAll("%", "!%").replaceAll("_", "!_");
        values.push(`%${escaped}%`);
        conditions.push(`w.display_name ILIKE $${values.length} ESCAPE '!'`);
      }
      if (status) {
        values.push(status);
        conditions.push(`w.status = $${values.length}`);
      }
      if (cursor) {
        values.push(cursor.createdAt, cursor.workId);
        conditions.push(`(w.created_at, w.id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
      }
      values.push(safeLimit + 1);
      const result = await pool.query<SqlRow>(
        `SELECT ${ownedWorkColumns},
           to_char(w.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at
         FROM ${s}.works w
         LEFT JOIN LATERAL (
           SELECT a.id, a.attempt_no, a.state, a.upstream_id, a.upstream_expires_at, a.retry_count, a.failure_code, a.lease_expires_at, a.result, a.updated_at
           FROM ${s}.work_attempts a WHERE a.work_id = w.id ORDER BY a.attempt_no DESC LIMIT 1
         ) a ON true
         LEFT JOIN LATERAL (
           SELECT a.result FROM ${s}.work_attempts a
           WHERE a.work_id = w.id AND a.result IS NOT NULL ORDER BY a.attempt_no DESC LIMIT 1
         ) retained ON true
         WHERE ${conditions.join(" AND ")}
         ORDER BY w.created_at DESC, w.id DESC LIMIT $${values.length}`,
        values,
      );
      const hasMore = result.rows.length > safeLimit;
      const rows = result.rows.slice(0, safeLimit);
      const last = rows.at(-1);
      return {
        items: rows.map(ownedWork),
        nextCursor: hasMore && last
          ? encodeOwnedWorkCursor({ createdAt: String(last.cursor_created_at), workId: id<WorkId>(last.id, "id") })
          : null,
      };
    },

    async requestDelete({ workId, ownerId }) {
      return transaction(pool, async (client) => {
        const work = await client.query<SqlRow>(
          `SELECT status, storage_cleanup_status, upstream_cleanup_status FROM ${s}.works
           WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
          [workId, ownerId],
        );
        const row = work.rows[0];
        if (!row) return null;
        if (row.status === "deleted") {
          return { status: "deleted", storageCleanupStatus: storageCleanupStatus(row.storage_cleanup_status), upstreamCleanupStatus: cleanupStatus(row.upstream_cleanup_status) } satisfies DeleteReceipt;
        }
        if (row.status === "deleting") {
          return { status: "deleting", storageCleanupStatus: storageCleanupStatus(row.storage_cleanup_status), upstreamCleanupStatus: cleanupStatus(row.upstream_cleanup_status) } satisfies DeleteReceipt;
        }
        await client.query(
          `UPDATE ${s}.works SET status = 'deleting', deleted_at = COALESCE(deleted_at, clock_timestamp()),
           display_name = NULL, source_sha256 = NULL, source_size = NULL, content_type = NULL,
           storage_cleanup_status = 'pending', upstream_cleanup_status = 'pending',
           cleanup_next_run_at = clock_timestamp(), cleanup_lease_owner = NULL, cleanup_lease_expires_at = NULL,
           staging_lease_owner = NULL, staging_lease_expires_at = NULL,
           cleanup_error_code = NULL, updated_at = clock_timestamp()
           WHERE id = $1`,
          [workId],
        );
        await client.query(
          `UPDATE ${s}.work_attempts a SET
             result = NULL,
             upstream_cleanup_attempts = 0,
             upstream_cleanup_error_code = NULL,
             upstream_cleanup_status = CASE
               WHEN a.upstream_id IS NOT NULL THEN 'pending'
               WHEN a.state IN ('submitting', 'submission-unknown') THEN 'unknown'
               ELSE 'confirmed'
             END,
             updated_at = clock_timestamp()
           FROM ${s}.works w WHERE a.work_id = w.id AND w.id = $1`,
          [workId],
        );
        const final = await client.query<SqlRow>(
          `SELECT status, storage_cleanup_status, upstream_cleanup_status FROM ${s}.works WHERE id = $1`,
          [workId],
        );
        return { status: "deleting", storageCleanupStatus: storageCleanupStatus(final.rows[0].storage_cleanup_status), upstreamCleanupStatus: cleanupStatus(final.rows[0].upstream_cleanup_status) } satisfies DeleteReceipt;
      });
    },

    async claimNext(workerId, leaseMs) {
      return transaction(pool, async (client) => {
        await client.query(
          `WITH expired AS (
             UPDATE ${s}.work_attempts a SET state = 'submission-unknown', failure_code = 'submission-outcome-unknown',
               lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
             FROM ${s}.works w
             WHERE a.work_id = w.id AND w.deleted_at IS NULL AND a.state = 'submitting'
               AND (a.lease_expires_at IS NULL OR a.lease_expires_at <= clock_timestamp())
             RETURNING a.work_id
           )
           UPDATE ${s}.works w SET status = 'submission-unknown', updated_at = clock_timestamp()
           FROM (SELECT DISTINCT work_id FROM expired) e WHERE w.id = e.work_id AND w.deleted_at IS NULL`,
        );
        const result = await client.query<SqlRow>(
          `WITH candidate AS (
             SELECT a.id FROM ${s}.work_attempts a JOIN ${s}.works w ON w.id = a.work_id
             WHERE w.deleted_at IS NULL AND a.state IN ('queued', 'running', 'capturing')
               AND a.next_run_at <= clock_timestamp()
               AND (a.lease_expires_at IS NULL OR a.lease_expires_at <= clock_timestamp())
             ORDER BY a.next_run_at, a.upstream_expires_at ASC NULLS LAST, a.created_at
             FOR UPDATE OF a SKIP LOCKED LIMIT 1
           )
           UPDATE ${s}.work_attempts a SET lease_owner = $1,
             lease_expires_at = clock_timestamp() + ($2::double precision * interval '1 millisecond'),
             lease_generation = lease_generation + 1, updated_at = clock_timestamp()
           FROM candidate c, ${s}.works w
           WHERE a.id = c.id AND w.id = a.work_id
           RETURNING w.id AS work_id, a.id AS attempt_id, a.attempt_no, w.service, w.display_name,
             w.original_object_key, w.source_sha256, w.content_type, w.source_size, a.state, a.upstream_id,
             a.upstream_expires_at, a.retry_count, a.lease_owner, a.lease_generation, a.lease_expires_at`,
          [workerId, leaseMs],
        );
        return result.rows[0] ? attemptClaim(result.rows[0]) : null;
      });
    },

    async markSubmissionStarted(claim) {
      if (claim.state !== "queued") return false;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET state = 'submitting', updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = 'queued'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString()],
        );
        if (changed.rowCount) await updateWorkStatus(client, claim.workId, "submitting");
        return Boolean(changed.rowCount);
      });
    },

    async attachUpstreamJob(claim, upstreamId, expiresAt) {
      return transaction(pool, async (client) => {
        const work = await lockWork(client, claim.workId, true);
        if (!work) return false;
        const changed = await client.query<SqlRow>(
          `UPDATE ${s}.work_attempts a SET state = 'running', upstream_id = $4, upstream_expires_at = $5,
             next_run_at = clock_timestamp(), lease_owner = NULL, lease_expires_at = NULL, failure_code = NULL,
             updated_at = clock_timestamp()
           WHERE ${leaseWhere} AND a.work_id = $6 AND a.state = 'submitting'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), upstreamId, expiresAt ?? null, claim.workId],
        );
        if (!changed.rowCount) return false;
        if (work.deleted_at === null) await updateWorkStatus(client, claim.workId, "running");
        else {
          await client.query(
            `UPDATE ${s}.work_attempts SET upstream_cleanup_status = 'pending'
             WHERE id = $1`,
            [claim.attemptId],
          );
          await client.query(`UPDATE ${s}.works SET upstream_cleanup_status = 'pending', cleanup_next_run_at = clock_timestamp() WHERE id = $1`, [claim.workId]);
        }
        return true;
      });
    },

    async markSubmissionRejected(claim, failureCode) {
      return transaction(pool, async (client) => {
        const work = await lockWork(client, claim.workId, true);
        if (!work) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET state = 'failed', failure_code = $4,
             upstream_cleanup_status = CASE WHEN w.deleted_at IS NULL THEN a.upstream_cleanup_status ELSE 'confirmed' END,
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND a.state = 'submitting'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), failureCode],
        );
        if (!changed.rowCount) return false;
        if (work.deleted_at === null) await updateWorkStatus(client, claim.workId, "failed");
        else await client.query(`UPDATE ${s}.works SET upstream_cleanup_status = 'confirmed' WHERE id = $1`, [claim.workId]);
        return true;
      });
    },

    async markSubmissionUnknown(claim) {
      return transaction(pool, async (client) => {
        const work = await lockWork(client, claim.workId, true);
        if (!work) return false;
        const changed = await client.query<SqlRow>(
          `UPDATE ${s}.work_attempts a SET state = 'submission-unknown', failure_code = 'submission-outcome-unknown',
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND a.state = 'submitting'
           RETURNING w.deleted_at`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString()],
        );
        if (!changed.rowCount) return false;
        if (work.deleted_at === null) await updateWorkStatus(client, claim.workId, "submission-unknown");
        else await client.query(`UPDATE ${s}.works SET upstream_cleanup_status = 'unknown' WHERE id = $1`, [claim.workId]);
        return true;
      });
    },

    async recordPreflightFailure(claim, failureCode, maxRetries, retryAfterMs) {
      if (claim.state !== "queued") return false;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query<SqlRow>(
          `UPDATE ${s}.work_attempts a SET retry_count = retry_count + 1,
             state = CASE WHEN retry_count + 1 >= $4 THEN 'failed' ELSE 'queued' END,
             failure_code = CASE WHEN retry_count + 1 >= $4 THEN $5 ELSE NULL END,
             next_run_at = clock_timestamp() + ($6::double precision * interval '1 millisecond'),
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = 'queued'
           RETURNING a.state`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), maxRetries, failureCode, retryAfterMs],
        );
        if (!changed.rowCount) return false;
        if (changed.rows[0].state === "failed") await updateWorkStatus(client, claim.workId, "failed");
        return true;
      });
    },

    async markAttemptFailed(claim, failureCode) {
      return transaction(pool, async (client) => {
        const work = await lockWork(client, claim.workId, true);
        if (!work) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET state = 'failed', failure_code = $4,
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           WHERE ${leaseWhere} AND a.work_id = $5`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), failureCode, claim.workId],
        );
        if (changed.rowCount && work.deleted_at === null) await updateWorkStatus(client, claim.workId, "failed");
        return Boolean(changed.rowCount);
      });
    },

    async markCapturing(claim) {
      if (claim.state !== "running") return false;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET state = 'capturing', next_run_at = clock_timestamp(),
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = 'running'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString()],
        );
        if (changed.rowCount) await updateWorkStatus(client, claim.workId, "capturing");
        return Boolean(changed.rowCount);
      });
    },

    async scheduleNextPoll(claim, delayMs) {
      if (claim.state !== "running" && claim.state !== "capturing") return false;
      const nextState = claim.state;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET next_run_at = clock_timestamp() + ($4::double precision * interval '1 millisecond'),
             lease_owner = NULL, lease_expires_at = NULL, failure_code = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = $5`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), delayMs, nextState],
        );
        return Boolean(changed.rowCount);
      });
    },

    async recordTransientFailure(claim, failureCode, maxRetries, retryAfterMs) {
      if (claim.state !== "running" && claim.state !== "capturing") return false;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query<SqlRow>(
          `UPDATE ${s}.work_attempts a SET retry_count = retry_count + 1,
             state = CASE WHEN retry_count + 1 >= $4 THEN 'failed' ELSE a.state END,
             failure_code = $5, next_run_at = clock_timestamp() + ($6::double precision * interval '1 millisecond'),
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = $7
           RETURNING a.state`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), maxRetries, failureCode, retryAfterMs, claim.state],
        );
        if (!changed.rowCount) return false;
        if (changed.rows[0].state === "failed") await updateWorkStatus(client, claim.workId, "failed");
        return true;
      });
    },

    async registerResultObject(claim, key) {
      if (claim.state !== "capturing") return false;
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const result = await client.query(
          `UPDATE ${s}.work_attempts a SET result_object_keys = CASE
               WHEN a.result_object_keys @> jsonb_build_array($4::text) THEN a.result_object_keys
               ELSE a.result_object_keys || jsonb_build_array($4::text) END,
             updated_at = clock_timestamp()
           WHERE ${leaseWhere} AND a.work_id = $5 AND a.state = 'capturing'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), key, claim.workId],
        );
        return Boolean(result.rowCount);
      });
    },

    async publishResultObject(claim, key, write) {
      if (claim.state !== "capturing") return false;
      return transaction(pool, async (client) => {
        const eligible = await client.query(
          `SELECT w.id FROM ${s}.work_attempts a JOIN ${s}.works w ON w.id = a.work_id
           WHERE ${leaseWhere} AND w.deleted_at IS NULL AND a.state = 'capturing'
           FOR SHARE OF w, a`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString()],
        );
        if (!eligible.rowCount) return false;
        await write();
        const tracked = await client.query(
          `SELECT 1 FROM ${s}.work_attempts WHERE id = $1 AND result_object_keys @> jsonb_build_array($2::text)`,
          [claim.attemptId, key],
        );
        if (!tracked.rowCount) throw new Error("Result object was not registered before publication");
        return true;
      });
    },

    async completeAttempt(claim, finalState, result) {
      if (claim.state !== "capturing") return false;
      const serialized = JSON.stringify(result);
      if (serialized === undefined) throw new Error("Job result must be JSON serializable");
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET state = $4, result = $5::jsonb, failure_code = NULL,
             lease_owner = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE ${leaseWhere} AND a.work_id = w.id AND w.deleted_at IS NULL AND a.state = 'capturing'`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), finalState, serialized],
        );
        if (changed.rowCount) await updateWorkStatus(client, claim.workId, finalState);
        return Boolean(changed.rowCount);
      });
    },

    async renewAttemptLease(claim, leaseMs) {
      return transaction(pool, async (client) => {
        if (!(await lockWork(client, claim.workId))) return false;
        const result = await client.query(
          `UPDATE ${s}.work_attempts a SET lease_expires_at = clock_timestamp() + ($4::double precision * interval '1 millisecond'),
             updated_at = clock_timestamp()
           WHERE ${leaseWhere} AND a.work_id = $5`,
          [claim.attemptId, claim.lease.workerId, claim.lease.generation.toString(), leaseMs, claim.workId],
        );
        return Boolean(result.rowCount);
      });
    },

    async claimDeletion(workerId, leaseMs) {
      return transaction(pool, async (client) => {
        await client.query(
          `WITH expired_stages AS (
             SELECT id FROM ${s}.works WHERE status = 'staging' AND staging_lease_expires_at <= clock_timestamp()
             FOR UPDATE SKIP LOCKED
           )
           UPDATE ${s}.works w SET status = 'deleting', deleted_at = clock_timestamp(), display_name = NULL,
             source_sha256 = NULL, source_size = NULL, content_type = NULL,
             staging_lease_owner = NULL, staging_lease_expires_at = NULL,
             storage_cleanup_status = 'pending', upstream_cleanup_status = 'confirmed',
             cleanup_next_run_at = clock_timestamp(), cleanup_lease_owner = NULL, cleanup_lease_expires_at = NULL,
             updated_at = clock_timestamp()
           FROM expired_stages e WHERE w.id = e.id`,
        );
        const result = await client.query<SqlRow>(
          `WITH candidate AS (
             SELECT w.id FROM ${s}.works w
             WHERE w.status = 'deleting' AND w.cleanup_next_run_at <= clock_timestamp()
               AND (w.cleanup_lease_expires_at IS NULL OR w.cleanup_lease_expires_at <= clock_timestamp())
               AND NOT EXISTS (
                 SELECT 1 FROM ${s}.work_attempts a WHERE a.work_id = w.id AND a.lease_expires_at > clock_timestamp()
               )
             ORDER BY w.cleanup_next_run_at, w.created_at
             FOR UPDATE OF w SKIP LOCKED LIMIT 1
           )
           UPDATE ${s}.works w SET cleanup_lease_owner = $1,
             cleanup_lease_expires_at = clock_timestamp() + ($2::double precision * interval '1 millisecond'),
             cleanup_fence = cleanup_fence + 1, updated_at = clock_timestamp()
           FROM candidate c WHERE w.id = c.id
           RETURNING w.id, w.original_object_key, w.cleanup_lease_owner, w.cleanup_fence, w.cleanup_lease_expires_at`,
          [workerId, leaseMs],
        );
        if (!result.rowCount) return null;
        const row = result.rows[0];
        const attempts = await client.query<SqlRow>(
          `SELECT a.id, w.service, a.state, a.upstream_id, a.upstream_cleanup_status, a.upstream_cleanup_attempts, a.result_object_keys
           FROM ${s}.work_attempts a JOIN ${s}.works w ON w.id = a.work_id WHERE a.work_id = $1 ORDER BY a.attempt_no`,
          [row.id],
        );
        return {
          workId: id<WorkId>(row.id, "id"),
          originalObjectKey: row.original_object_key === null ? null : id<ObjectKey>(row.original_object_key, "original_object_key"),
          lease: {
            workerId: id<WorkerId>(row.cleanup_lease_owner, "cleanup_lease_owner"),
            generation: BigInt(String(row.cleanup_fence)),
            expiresAt: date(row.cleanup_lease_expires_at, "cleanup_lease_expires_at"),
          },
          attempts: attempts.rows.map((item): ClaimedDeletionAttempt => ({
            attemptId: id<AttemptId>(item.id, "attempt_id"),
            service: service(item.service),
            state: state(item.state),
            upstreamId: item.upstream_id === null ? null : id<UpstreamId>(item.upstream_id, "upstream_id"),
            upstreamCleanupStatus: cleanupStatus(item.upstream_cleanup_status),
            upstreamCleanupAttempts: integer(item.upstream_cleanup_attempts, "upstream_cleanup_attempts"),
            resultObjectKeys: jsonKeys(item.result_object_keys),
          })),
        } satisfies ClaimedDeletion;
      });
    },

    async renewDeletionLease(claim, leaseMs) {
      const result = await pool.query(
        `UPDATE ${s}.works w SET cleanup_lease_expires_at = clock_timestamp() + ($4::double precision * interval '1 millisecond'),
           updated_at = clock_timestamp()
         WHERE ${cleanupLeaseWhere} AND w.status = 'deleting'`,
        [claim.workId, claim.lease.workerId, claim.lease.generation.toString(), leaseMs],
      );
      return Boolean(result.rowCount);
    },

    async markUpstreamCleanup(claim, attemptId, cleanup, errorCode) {
      return transaction(pool, async (client) => {
        const changed = await client.query(
          `UPDATE ${s}.work_attempts a SET upstream_cleanup_status = $4,
             upstream_cleanup_attempts = upstream_cleanup_attempts + CASE WHEN $4 IN ('pending', 'failed') THEN 1 ELSE 0 END,
             upstream_cleanup_error_code = $5, updated_at = clock_timestamp()
           FROM ${s}.works w WHERE a.work_id = w.id AND w.id = $1 AND a.id = $6
             AND ${cleanupLeaseWhere} AND w.status = 'deleting'`,
          [claim.workId, claim.lease.workerId, claim.lease.generation.toString(), cleanup, errorCode ?? null, attemptId],
        );
        return Boolean(changed.rowCount);
      });
    },

    async finishDeletionSweep(claim, outcome) {
      return transaction(pool, async (client) => {
        const lock = await client.query<SqlRow>(
          `SELECT w.id FROM ${s}.works w WHERE ${cleanupLeaseWhere} AND w.status = 'deleting' FOR UPDATE`,
          [claim.workId, claim.lease.workerId, claim.lease.generation.toString()],
        );
        if (!lock.rowCount) return false;
        if (outcome.storageConfirmed) {
          await client.query(
            `UPDATE ${s}.works SET storage_cleanup_status = 'confirmed', updated_at = clock_timestamp() WHERE id = $1`,
            [claim.workId],
          );
        } else {
          await client.query(
            `UPDATE ${s}.works SET storage_cleanup_status = 'unconfirmed', cleanup_error_code = $2, updated_at = clock_timestamp() WHERE id = $1`,
            [claim.workId, outcome.errorCode ?? 'storage-delete-unconfirmed'],
          );
        }
        const statuses = await client.query<SqlRow>(
          `SELECT COUNT(*) FILTER (WHERE upstream_cleanup_status = 'pending')::int AS pending,
             COUNT(*) FILTER (WHERE upstream_cleanup_status = 'unknown')::int AS unknown,
             COUNT(*) FILTER (WHERE upstream_cleanup_status = 'unsupported')::int AS unsupported,
             COUNT(*) FILTER (WHERE upstream_cleanup_status = 'failed')::int AS failed
           FROM ${s}.work_attempts WHERE work_id = $1`,
          [claim.workId],
        );
        const counts = statuses.rows[0];
        const pending = integer(counts.pending, "pending cleanup count");
        let aggregate: UpstreamCleanupStatus = "confirmed";
        if (pending) aggregate = "pending";
        else if (integer(counts.failed, "failed cleanup count")) aggregate = "failed";
        else if (integer(counts.unknown, "unknown cleanup count")) aggregate = "unknown";
        else if (integer(counts.unsupported, "unsupported cleanup count")) aggregate = "unsupported";
        await client.query(`UPDATE ${s}.works SET upstream_cleanup_status = $2 WHERE id = $1`, [claim.workId, aggregate]);

        const terminal = outcome.storageConfirmed && pending === 0;
        if (terminal) {
          await client.query(`DELETE FROM ${s}.work_attempts WHERE work_id = $1`, [claim.workId]);
          await client.query(
            `UPDATE ${s}.works SET status = 'deleted', owner_id = NULL, display_name = NULL, original_object_key = NULL,
               source_sha256 = NULL, source_size = NULL, content_type = NULL,
               cleanup_next_run_at = NULL, cleanup_lease_owner = NULL, cleanup_lease_expires_at = NULL,
               cleanup_error_code = NULL, updated_at = clock_timestamp() WHERE id = $1`,
            [claim.workId],
          );
        } else {
          await client.query(
            `UPDATE ${s}.works SET cleanup_next_run_at = clock_timestamp() + ($2::double precision * interval '1 millisecond'),
               cleanup_attempts = cleanup_attempts + 1, cleanup_lease_owner = NULL, cleanup_lease_expires_at = NULL,
               updated_at = clock_timestamp() WHERE id = $1`,
            [claim.workId, outcome.retryAfterMs],
          );
        }
        return true;
      });
    },
  };
}

const ownedWorkColumns = `w.id, w.service, w.display_name, w.status, w.source_size, w.content_type, w.created_at, w.updated_at,
  a.id AS attempt_id, a.attempt_no, a.state AS attempt_state, a.upstream_id, a.upstream_expires_at, a.lease_expires_at AS attempt_lease_expires_at,
  a.retry_count, a.failure_code, a.result AS attempt_result, retained.result AS work_result, a.updated_at AS attempt_updated_at`;
