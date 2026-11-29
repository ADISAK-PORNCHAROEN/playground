import { apiFailure, ownerId, validWorkId } from "@/server/work-api";
import { pool, prefix } from "@/server/stt-review";
import { createMinioStore } from "@/server/storage/minio";

const maxMediaBytes = 64 * 1024 * 1024;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const owner = await ownerId(); const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });
    const { rows } = await pool.query(`SELECT original_object_key, content_type FROM ${prefix}.works WHERE id=$1 AND owner_id=$2 AND service='stt' AND deleted_at IS NULL`, [id, owner]);
    if (!rows.length) return Response.json({ error: "Not found" }, { status: 404 });
    const object = await createMinioStore().get(rows[0].original_object_key);
    if (!object) return Response.json({ error: "Not found" }, { status: 404 });
    const chunks: Uint8Array[] = []; let size = 0;
    for await (const chunk of object.body) { size += chunk.length; if (size > maxMediaBytes) throw new Error("Media exceeds limit"); chunks.push(chunk); }
    const contentType = String(rows[0].content_type).toLowerCase();
    const mediaType = contentType.startsWith("audio/") || contentType === "video/mp4" ? contentType : "application/octet-stream";
    return new Response(Buffer.concat(chunks), { headers: { "Content-Type": mediaType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return apiFailure(error); }
}
