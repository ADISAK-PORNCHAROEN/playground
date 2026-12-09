import {
  appendTurn,
  apiFailure,
  ChatAttachmentLimitError,
  ChatUpstreamError,
  ownerId,
  publicMessage,
  sameOrigin,
  validWorkId,
} from "@/server/chat-api";
import { CHAT_UPLOAD_MAX_BYTES, chatUploadMediaType, safeChatFilename, validateChatUpload } from "@/server/chat-upload-policy";

const MAX_CHAT_REQUEST_BYTES = CHAT_UPLOAD_MAX_BYTES + 64 * 1024;

async function readBoundedFormData(request: Request): Promise<FormData> {
  if (!request.body) throw new SyntaxError("Missing request body");
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_CHAT_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new RangeError("Chat request is too large");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, size);
  return new Request(request.url, { method: "POST", headers: request.headers, body: bytes }).formData();
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid conversation ID." }, { status: 400 });
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_CHAT_REQUEST_BYTES) return Response.json({ error: "Chat request is too large." }, { status: 413 });
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;")) return Response.json({ error: "Expected a multipart chat request." }, { status: 415 });
    let body: FormData;
    try { body = await readBoundedFormData(request); }
    catch (error) {
      if (error instanceof RangeError) return Response.json({ error: "Chat request is too large." }, { status: 413 });
      return Response.json({ error: "Invalid chat request." }, { status: 400 });
    }
    const message = body.get("message");
    const idempotencyKey = body.get("idempotencyKey");
    const fileValue = body.get("file");
    if (typeof message !== "string" || !message.trim() || message.length > 10000 || typeof idempotencyKey !== "string" || !validWorkId(idempotencyKey)) return Response.json({ error: "Invalid message." }, { status: 400 });
    let file: File | null = null;
    if (fileValue !== null) {
      if (!(fileValue instanceof File)) return Response.json({ error: "Invalid chat attachment." }, { status: 400 });
      const failure = await validateChatUpload(fileValue);
      if (failure === "empty") return Response.json({ error: "The attached file is empty." }, { status: 400 });
      if (failure === "too-large") return Response.json({ error: "Chat attachments must be 20 MiB or smaller." }, { status: 413 });
      if (failure === "unsupported-type") return Response.json({ error: "Chat accepts PDF, PNG, and JPEG files only." }, { status: 415 });
      const mediaType = chatUploadMediaType(fileValue.name);
      if (!mediaType) return Response.json({ error: "Chat accepts PDF, PNG, and JPEG files only." }, { status: 415 });
      file = new File([fileValue], safeChatFilename(fileValue.name), { type: mediaType });
    }
    const result = await appendTurn(id, owner, idempotencyKey, message.trim(), file);
    return result ? Response.json({ messages: result.map(publicMessage) }, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Conversation not found." }, { status: 404 });
  } catch (error) {
    if (error instanceof ChatAttachmentLimitError) {
      return Response.json({ error: "This conversation already has an attachment. Start a new conversation to attach a file." }, { status: 409 });
    }
    if (error instanceof ChatUpstreamError) return Response.json({ error: "Chat service could not answer. Please try again." }, { status: error.status === 429 ? 429 : 502 });
    if (error instanceof Error && error.message === "Idempotency conflict") return Response.json({ error: "Message request conflicts with an earlier request." }, { status: 409 });
    return apiFailure(error);
  }
}
