import { apiFailure, createConversation, listConversations, ownerId, publicConversation, sameOrigin } from "@/server/chat-api";

export async function GET() {
  try {
    const owner = await ownerId();
    return Response.json({ items: (await listConversations(owner)).map(publicConversation) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    return Response.json({ conversation: publicConversation(await createConversation(owner)) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}
