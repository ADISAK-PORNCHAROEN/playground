import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { z } from "zod";
import { createPostgresJobRepository } from "../server/jobs/repository";
import type { WorkerId } from "../server/jobs/domain";
import { createOcrIntegration } from "../server/integrations/ocr";
import { createSttIntegration } from "../server/integrations/stt";
import { createMinioStore } from "../server/storage/minio";
import { createWorker } from "./runner";

const environment = z.object({
  DATABASE_URL: z.string().url(),
  JOB_DB_SCHEMA: z.string().default("app"),
  WORKER_LEASE_MS: z.coerce.number().int().min(90_000).max(10 * 60_000).default(120_000),
  WORKER_CLEANUP_LEASE_MS: z.coerce.number().int().min(90_000).max(10 * 60_000).default(120_000),
  WORKER_MAX_UPLOAD_BYTES: z.coerce.number().int().min(1).max(100 * 1024 * 1024).default(64 * 1024 * 1024),
  WORKER_MAX_RETRIES: z.coerce.number().int().min(1).max(20).default(8),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(60_000).default(5_000),
  WORKER_IDLE_INTERVAL_MS: z.coerce.number().int().min(100).max(60_000).default(1_000),
}).passthrough();

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const config = environment.parse(process.env);
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 4, connectionTimeoutMillis: 5_000 });
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  try {
    const repository = createPostgresJobRepository(pool, { schema: config.JOB_DB_SCHEMA });
    const schema = config.JOB_DB_SCHEMA;
    if (schema !== "app" && !/^playground_e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid worker database schema");
    await pool.query("SELECT 1");
    await pool.query(`SELECT id FROM "${schema}".works LIMIT 0`);
    const worker = createWorker({
      repository,
      objects: createMinioStore(process.env),
      ocr: createOcrIntegration(process.env),
      stt: createSttIntegration(process.env),
      workerId: randomUUID() as WorkerId,
      leaseMs: config.WORKER_LEASE_MS,
      cleanupLeaseMs: config.WORKER_CLEANUP_LEASE_MS,
      maxUploadBytes: config.WORKER_MAX_UPLOAD_BYTES,
      maxRetries: config.WORKER_MAX_RETRIES,
      pollIntervalMs: config.WORKER_POLL_INTERVAL_MS,
      idleIntervalMs: config.WORKER_IDLE_INTERVAL_MS,
    });
    await worker.run(controller.signal);
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "UnknownError";
  process.stderr.write(`worker startup failed: ${name}\n`);
  process.exitCode = 1;
});
