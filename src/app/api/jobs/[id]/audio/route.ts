import { apiFailure, ownerId, validWorkId } from "@/server/work-api";
import { pool, prefix } from "@/server/stt-review";
import { createMinioStore } from "@/server/storage/minio";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const owner = await ownerId(); const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });
    const { rows } = await pool.query(`SELECT original_object_key, content_type FROM ${prefix}.works WHERE id=$1 AND owner_id=$2 AND service='stt' AND deleted_at IS NULL`, [id, owner]);
    if (!rows.length) return Response.json({ error: "Not found" }, { status: 404 });
    const object = await createMinioStore().get(rows[0].original_object_key);
    if (!object) return Response.json({ error: "Not found" }, { status: 404 });
    const chunks: Uint8Array[] = []; let size = 0;
    for await (const chunk of object.body) { size += chunk.length; if (size > 25 * 1024 * 1024) throw new Error("Audio exceeds limit"); chunks.push(chunk); }
    return new Response(Buffer.concat(chunks), { headers: { "Content-Type": rows[0].content_type.startsWith("audio/") ? rows[0].content_type : "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return apiFailure(error); }
}
