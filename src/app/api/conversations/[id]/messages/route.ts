import { appendTurn, apiFailure, ChatUpstreamError, ownerId, publicMessage, sameOrigin, validWorkId } from "@/server/chat-api";

async function readMessageBody(request: Request): Promise<unknown> {
  if (!request.body) throw new SyntaxError("Missing body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32 * 1024) { await reader.cancel(); throw new RangeError("Body too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid conversation ID." }, { status: 400 });
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 32 * 1024) return Response.json({ error: "Message is too large." }, { status: 413 });
    const body = await readMessageBody(request);
    if (!body || typeof body !== "object" || !("message" in body) || !("idempotencyKey" in body) || typeof body.message !== "string" || !body.message.trim() || body.message.length > 10000 || typeof body.idempotencyKey !== "string" || !validWorkId(body.idempotencyKey)) return Response.json({ error: "Invalid message." }, { status: 400 });
    const result = await appendTurn(id, owner, body.idempotencyKey, body.message.trim());
    return result ? Response.json({ messages: result.map(publicMessage) }, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Conversation not found." }, { status: 404 });
  } catch (error) {
    if (error instanceof ChatUpstreamError) return Response.json({ error: "Chat service could not answer. Please try again." }, { status: error.status === 429 ? 429 : 502 });
    if (error instanceof RangeError) return Response.json({ error: "Message is too large." }, { status: 413 });
    if (error instanceof SyntaxError) return Response.json({ error: "Invalid message." }, { status: 400 });
    if (error instanceof Error && error.message === "Idempotency conflict") return Response.json({ error: "Message request conflicts with an earlier request." }, { status: 409 });
    return apiFailure(error);
  }
}
