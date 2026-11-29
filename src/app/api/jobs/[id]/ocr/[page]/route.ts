import { apiFailure, ownerId, validWorkId } from "@/server/work-api";
import { readOcrReview } from "@/server/ocr-review";
import { createMinioStore } from "@/server/storage/minio";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; page: string }> }) {
  try {
    const owner = await ownerId();
    const { id, page } = await params;
    if (!validWorkId(id) || !/^[1-9]\d{0,5}$/.test(page)) return Response.json({ error: "Invalid page." }, { status: 400 });
    const review = await readOcrReview(id, owner);
    const key = review?.result.pages.find(item => item.page_number === Number(page))?.imageObjectKey;
    if (!key) return Response.json({ error: "Page not found." }, { status: 404 });
    const image = await createMinioStore().get(key, { signal: AbortSignal.timeout(30000) });
    if (!image) return Response.json({ error: "Page not found." }, { status: 404 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of image.body) { size += chunk.byteLength; if (size > 32 * 1024 * 1024) throw new Error("Image too large"); chunks.push(chunk); }
    return new Response(Buffer.concat(chunks), { headers: { "Content-Type": image.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return apiFailure(error); }
}
