import { apiFailure, ownerId, sameOrigin, validWorkId } from "@/server/work-api";
import { pool, prefix, segmentsOf } from "@/server/stt-review";

type Context = { params: Promise<{ id: string }> };
async function load(id: string, owner: string) {
  return pool.query(`SELECT a.id, a.result, COALESCE(e.revision, 0) AS revision, e.texts FROM ${prefix}.works w JOIN LATERAL (SELECT id, result, state FROM ${prefix}.work_attempts WHERE work_id=w.id ORDER BY attempt_no DESC LIMIT 1) a ON true LEFT JOIN ${prefix}.stt_edits e ON e.attempt_id=a.id WHERE w.id=$1 AND w.owner_id=$2 AND w.deleted_at IS NULL AND w.service='stt' AND a.state='completed'`, [id, owner]);
}
export async function GET(_request: Request, context: Context) {
  try {
    const owner = await ownerId(); const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });
    const { rows } = await load(id, owner); if (!rows.length) return Response.json({ error: "Not found" }, { status: 404 });
    const segments = segmentsOf(rows[0].result);
    const texts = Array.isArray(rows[0].texts) && rows[0].texts.length === segments.length && rows[0].texts.every((value: unknown) => typeof value === "string") ? rows[0].texts : segments.map((s) => s.text);
    return Response.json({ segments, texts, revision: rows[0].revision }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}
export async function PUT(request: Request, context: Context) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin request" }, { status: 403 });
  try {
    const owner = await ownerId(); const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });
    if (!request.body) return Response.json({ error: "Invalid body" }, { status: 400 });
    const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 1024 * 1024) { await reader.cancel(); return Response.json({ error: "Too large" }, { status: 413 }); } chunks.push(value); }
    } finally { reader.releaseLock(); }
    const input = Buffer.concat(chunks).toString("utf8");
    let body: unknown; try { body = JSON.parse(input); } catch { return Response.json({ error: "Invalid body" }, { status: 400 }); }
    if (!body || typeof body !== "object" || !("revision" in body) || !("texts" in body) || !Number.isSafeInteger(body.revision) || typeof body.revision !== "number" || body.revision < 0 || !Array.isArray(body.texts) || !body.texts.every((text: unknown) => typeof text === "string" && text.length <= 10000)) return Response.json({ error: "Invalid body" }, { status: 400 });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = await client.query(`SELECT a.id, a.result FROM ${prefix}.works w JOIN LATERAL (SELECT id, result, state FROM ${prefix}.work_attempts WHERE work_id=w.id ORDER BY attempt_no DESC LIMIT 1) a ON true WHERE w.id=$1 AND w.owner_id=$2 AND w.deleted_at IS NULL AND w.service='stt' AND a.state='completed' FOR UPDATE OF w`, [id, owner]);
      if (!row.rowCount) { await client.query("ROLLBACK"); return Response.json({ error: "Not found" }, { status: 404 }); }
      if (segmentsOf(row.rows[0].result).length !== body.texts.length) { await client.query("ROLLBACK"); return Response.json({ error: "Segment count changed" }, { status: 409 }); }
      await client.query(`INSERT INTO ${prefix}.stt_edits (attempt_id, revision, texts) VALUES ($1,0,$2::jsonb) ON CONFLICT DO NOTHING`, [row.rows[0].id, JSON.stringify(segmentsOf(row.rows[0].result).map((s) => s.text))]);
      const update = await client.query(`UPDATE ${prefix}.stt_edits SET texts=$2::jsonb, revision=revision+1 WHERE attempt_id=$1 AND revision=$3 RETURNING revision`, [row.rows[0].id, JSON.stringify(body.texts), body.revision]);
      if (!update.rowCount) { await client.query("ROLLBACK"); return Response.json({ error: "Conflict. Reload before saving." }, { status: 409 }); }
      await client.query("COMMIT"); return Response.json({ revision: update.rows[0].revision }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  } catch (error) { return apiFailure(error); }
}

