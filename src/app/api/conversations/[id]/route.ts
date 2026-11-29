import { apiFailure, chatPool, conversation, deleteConversation, messages, ownerId, publicConversation, publicMessage, sameOrigin, validWorkId } from "@/server/chat-api";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid conversation ID." }, { status: 400 });
    const current = await conversation(chatPool, id, owner);
    if (!current) return Response.json({ error: "Conversation not found." }, { status: 404 });
    return Response.json({ conversation: publicConversation(current), messages: (await messages(chatPool, id)).map(publicMessage) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}
export async function DELETE(request: Request, context: Context) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid conversation ID." }, { status: 400 });
    return (await deleteConversation(id, owner)) ? new Response(null, { status: 204 }) : Response.json({ error: "Conversation not found." }, { status: 404 });
  } catch (error) { return apiFailure(error); }
}
