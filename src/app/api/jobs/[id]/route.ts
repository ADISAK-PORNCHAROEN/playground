import { apiFailure, jobs, ownerId, publicWork, sameOrigin, validWorkId } from "@/server/work-api";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid work ID." }, { status: 400 });
    const work = await jobs.getOwnedWork({ workId: id, ownerId: owner });
    return work ? Response.json({ work: publicWork(work) }, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Work not found." }, { status: 404 });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await context.params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid work ID." }, { status: 400 });
    const receipt = await jobs.requestDelete({ workId: id, ownerId: owner });
    return receipt ? Response.json(receipt, { status: 202, headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Work not found." }, { status: 404 });
  } catch (error) {
    return apiFailure(error);
  }
}
