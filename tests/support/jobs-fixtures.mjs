import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

export async function createJobsFixtures() {
  const base = new URL(process.env.DATABASE_URL);
  const raw = process.env.TEST_DATABASE_URL || "";
  const database = new URL(raw.includes("://") ? raw : `postgresql://${raw}`);
  if (!database.username) { database.username = base.username; database.password = base.password; }
  const pool = new pg.Pool({ connectionString: database.toString(), connectionTimeoutMillis: 5000 });
  const schema = `playground_e2e_${randomBytes(8).toString("hex")}`;
  const bucket = `playground-e2e-${randomUUID().slice(0, 12)}`;
  const rawEndpoint = process.env.MINIO_ENDPOINT || "";
  const endpoint = rawEndpoint.includes("://") ? rawEndpoint : `https://${rawEndpoint}`;
  if (new URL(endpoint).protocol !== "https:") throw new Error("Job fixtures require an HTTPS MinIO endpoint");
  const client = new S3Client({ endpoint, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY || "", secretAccessKey: process.env.MINIO_SECRET_KEY || "" } });
  let schemaCreated = false;
  let bucketCreated = false;
  async function cleanup() {
    let upstreamCleanupSucceeded = false;
    let bucketCleanupSucceeded = !bucketCreated;
    try {
      if (schemaCreated) {
        const { rows } = await pool.query(`SELECT DISTINCT w.service, a.upstream_id FROM "${schema}".work_attempts a JOIN "${schema}".works w ON w.id = a.work_id WHERE a.upstream_id IS NOT NULL`);
        for (const { service, upstream_id: id } of rows) {
          if (service === "ocr") {
            if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid OCR fixture identifier");
            const origin = new URL(process.env.OCR_API_URL || "http://192.168.1.112:8001");
            const response = await fetch(new URL(`/api/v1/ocr/jobs/${id}`, origin), { method: "DELETE", signal: AbortSignal.timeout(10000) });
            if (response.status !== 204 && response.status !== 404) throw new Error(`Could not remove OCR fixture (${response.status})`);
          } else if (service === "stt") {
            if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid STT fixture identifier");
            if (!process.env.STT_DELETE_TOKEN) throw new Error("STT cleanup token is missing; test schema retained");
            const origin = new URL(process.env.STT_API_URL || "http://192.168.1.112:8002");
            let deleted = false;
            for (let attempt = 0; attempt < 120; attempt += 1) {
              const response = await fetch(new URL(`/jobs/${id}`, origin), {
                method: "DELETE",
                headers: { authorization: `Bearer ${process.env.STT_DELETE_TOKEN}` },
                signal: AbortSignal.timeout(10000),
              });
              if (response.status === 204 || response.status === 404) { deleted = true; break; }
              if (response.status !== 409) throw new Error(`Could not remove STT fixture (${response.status})`);
              await delay(1000);
            }
            if (!deleted) throw new Error("STT fixture stayed active; test schema retained");
          } else {
            throw new Error("Unknown test fixture service");
          }
        }
      }
      upstreamCleanupSucceeded = true;
      if (bucketCreated) {
        const list = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
        if (list.IsTruncated) throw new Error("Test bucket contains too many objects to safely clean");
        const objects = (list.Contents || []).map((object) => ({ Key: object.Key }));
        if (objects.length) await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects } }));
        await client.send(new DeleteBucketCommand({ Bucket: bucket }));
        bucketCleanupSucceeded = true;
      }
    } finally {
      try {
        if (schemaCreated && upstreamCleanupSucceeded && bucketCleanupSucceeded) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
        else if (schemaCreated) console.error(`Test schema retained for cleanup: ${schema}`);
      }
      finally { await pool.end(); client.destroy(); }
    }
  }
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`); schemaCreated = true;
    const migration = await readFile("migrations/0100_durable_jobs.sql", "utf8");
    await pool.query(migration.replace("CREATE SCHEMA IF NOT EXISTS app;", "").replaceAll("app.", `"${schema}".`));
    const historyMigration = await readFile("migrations/0101_owned_job_history.sql", "utf8");
    await pool.query(historyMigration.replaceAll("app.", `"${schema}".`));
    for (const file of ["migrations/0001_demo_history.sql", "migrations/0002_demo_history_prompt.sql"]) {
      const sql = await readFile(file, "utf8");
      await pool.query(sql.replaceAll("app.", `"${schema}".`));
    }
    const sttMigration = await readFile("migrations/0300_stt_edits.sql", "utf8");
    await pool.query(sttMigration.replaceAll("app.", `"${schema}".`));
    const chatMigration = await readFile("migrations/0200_chat_conversations.sql", "utf8");
    await pool.query(chatMigration.replace("CREATE SCHEMA IF NOT EXISTS chat;", "").replaceAll("chat.", `"${schema}".`));
    const chatAttachmentMigration = await readFile("migrations/0201_chat_message_attachments.sql", "utf8");
    await pool.query(chatAttachmentMigration.replaceAll("chat.", `"${schema}".`));
    await client.send(new CreateBucketCommand({ Bucket: bucket })); bucketCreated = true;
    return { env: { E2E_ISOLATED_DATABASE_URL: database.toString(), E2E_JOB_SCHEMA: schema, MINIO_BUCKET: bucket }, cleanup };
  } catch {
    await cleanup();
    throw new Error("Could not prepare isolated job test fixtures");
  }
}
