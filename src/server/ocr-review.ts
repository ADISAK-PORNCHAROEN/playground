import { Pool } from "pg";
import { z } from "zod";

const schemaName = process.env.NODE_ENV !== "production" ? process.env.E2E_JOB_SCHEMA : undefined;
if (schemaName && !/^playground_e2e_[a-f0-9]{16}$/.test(schemaName)) throw new Error("Invalid test schema");
const schema = `"${schemaName ?? "app"}"`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 });

const pageSchema = z.object({ page_number: z.number().int().positive(), status: z.string(), original_text: z.string().nullable().optional(), imageObjectKey: z.string().nullable().optional() }).passthrough();
const resultSchema = z.object({ pages: z.array(pageSchema), edits: z.record(z.string(), z.object({ text: z.string(), revision: z.number().int().positive() })).optional() }).passthrough();

export async function readOcrReview(workId: string, owner: string) {
  const result = await pool.query(`SELECT a.id, a.result FROM ${schema}.works w JOIN LATERAL (SELECT id, result FROM ${schema}.work_attempts WHERE work_id=w.id AND result IS NOT NULL ORDER BY attempt_no DESC LIMIT 1) a ON true WHERE w.id=$1 AND w.owner_id=$2 AND w.service='ocr' AND w.deleted_at IS NULL`, [workId, owner]);
  if (!result.rowCount || !result.rows[0].result) return null;
  const parsed = resultSchema.safeParse(result.rows[0].result);
  if (!parsed.success) return null;
  return { attemptId: String(result.rows[0].id), result: parsed.data };
}

export async function saveOcrEdit(workId: string, owner: string, attemptId: string, pageNumber: number, revision: number, text: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const work = await client.query(`SELECT id FROM ${schema}.works WHERE id=$1 AND owner_id=$2 AND service='ocr' AND deleted_at IS NULL FOR UPDATE`, [workId, owner]);
    if (!work.rowCount) { await client.query("ROLLBACK"); return "not-found"; }
    const latest = await client.query(`SELECT id,result FROM ${schema}.work_attempts WHERE work_id=$1 AND result IS NOT NULL ORDER BY attempt_no DESC LIMIT 1 FOR UPDATE`, [workId]);
    if (!latest.rowCount || latest.rows[0].id !== attemptId) { await client.query("ROLLBACK"); return "conflict"; }
    const parsed = resultSchema.safeParse(latest.rows[0].result);
    if (!parsed.success || !parsed.data.pages.some(page => page.page_number === pageNumber && page.status === "completed")) { await client.query("ROLLBACK"); return "not-found"; }
    const edits = parsed.data.edits ?? {};
    if ((edits[String(pageNumber)]?.revision ?? 0) !== revision) { await client.query("ROLLBACK"); return "conflict"; }
    edits[String(pageNumber)] = { text, revision: revision + 1 };
    await client.query(`UPDATE ${schema}.work_attempts SET result=$2::jsonb, updated_at=clock_timestamp() WHERE id=$1`, [attemptId, JSON.stringify({ ...parsed.data, edits })]);
    await client.query("COMMIT");
    return "saved";
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
