import { apiFailure, jobs, newAttemptId, ownerId, publicWork, sameOrigin, validWorkId } from "@/server/work-api";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid work ID." }, { status: 400 });
    const current = await jobs.getOwnedWork({ workId: id, ownerId: owner });
    if (!current) return Response.json({ error: "Work not found." }, { status: 404 });
    if (!await jobs.retryWork({ workId: id, ownerId: owner, attemptId: newAttemptId() })) return Response.json({ error: "Work cannot be retried." }, { status: 409 });
    const work = await jobs.getOwnedWork({ workId: id, ownerId: owner });
    if (!work) return Response.json({ error: "Work not found." }, { status: 404 });
    return Response.json({ work: publicWork(work) }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiFailure(error);
  }
}
