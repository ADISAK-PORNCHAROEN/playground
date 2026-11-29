import { apiFailure, getConversationAttachment, ownerId, validWorkId } from "@/server/chat-api";
import { createMinioStore } from "@/server/storage/minio";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export async function GET(_request: Request, context: { params: Promise<{ id: string; messageId: string }> }) {
  try {
    const owner = await ownerId();
    const { id, messageId } = await context.params;
    if (!validWorkId(id) || !validWorkId(messageId)) return Response.json({ error: "Invalid attachment ID." }, { status: 400 });

    const attachment = await getConversationAttachment(id, messageId, owner);
    if (!attachment) return Response.json({ error: "Attachment not found." }, { status: 404 });
    const object = await createMinioStore().get(attachment.object_key, { signal: AbortSignal.timeout(30000) });
    if (!object) return Response.json({ error: "Attachment not found." }, { status: 404 });
    if (object.size !== null && object.size !== attachment.size_bytes) throw new Error("Stored chat attachment size mismatch");

    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of object.body) {
      size += chunk.byteLength;
      if (size > MAX_ATTACHMENT_BYTES) throw new Error("Stored chat attachment exceeds limit");
      chunks.push(chunk);
    }
    if (size !== attachment.size_bytes) throw new Error("Stored chat attachment is incomplete");

    return new Response(Buffer.concat(chunks), {
      headers: {
        "Content-Type": attachment.media_type,
        "Content-Length": String(size),
        "Content-Disposition": attachment.media_type.startsWith("image/") ? "inline" : "attachment",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) { return apiFailure(error); }
}
