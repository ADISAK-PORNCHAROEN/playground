import { z } from "zod";
import { apiFailure, ownerId, sameOrigin, validWorkId } from "@/server/work-api";
import { readOcrReview, saveOcrEdit } from "@/server/ocr-review";

const editSchema = z.object({ attemptId: z.string().uuid(), pageNumber: z.number().int().positive(), revision: z.number().int().nonnegative(), text: z.string().max(500000) }).strict();
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const owner = await ownerId();
    const { id } = await params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid work ID." }, { status: 400 });
    const review = await readOcrReview(id, owner);
    if (!review) return Response.json({ error: "OCR result not found." }, { status: 404 });
    const pages = review.result.pages.map(page => ({ pageNumber: page.page_number, status: page.status, originalText: page.original_text ?? "", hasImage: Boolean(page.imageObjectKey), edit: review.result.edits?.[String(page.page_number)] ?? null }));
    return Response.json({ attemptId: review.attemptId, pages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}

export async function PUT(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  try {
    const owner = await ownerId();
    const { id } = await params;
    if (!validWorkId(id)) return Response.json({ error: "Invalid work ID." }, { status: 400 });
    if (Number(request.headers.get("content-length")) > 1024 * 1024) return Response.json({ error: "Edit is too large." }, { status: 413 });
    if (!request.body) return Response.json({ error: "Invalid edit." }, { status: 400 });
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024 * 1024) { await reader.cancel(); return Response.json({ error: "Edit is too large." }, { status: 413 }); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return Response.json({ error: "Invalid edit." }, { status: 400 }); }
    const parsed = editSchema.safeParse(body);
    if (!parsed.success) return Response.json({ error: "Invalid edit." }, { status: 400 });
    const value = parsed.data;
    const result = await saveOcrEdit(id, owner, value.attemptId, value.pageNumber, value.revision, value.text);
    if (result === "not-found") return Response.json({ error: "Page not found." }, { status: 404 });
    if (result === "conflict") return Response.json({ error: "This page changed in another session. Reload before saving." }, { status: 409 });
    return Response.json({ revision: value.revision + 1 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiFailure(error); }
}
