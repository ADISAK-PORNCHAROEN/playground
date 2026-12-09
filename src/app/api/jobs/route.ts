import { createHash, randomUUID } from "node:crypto";
import { apiFailure, jobs, newAttemptId, ownerId, publicWork, sameOrigin } from "@/server/work-api";
import type { AttemptState, ObjectKey, WorkId } from "@/server/jobs/domain";
import type { UploadStage } from "@/server/jobs/repository-types";
import { parseOwnedWorkCursor } from "@/server/jobs/history-cursor";
import { createMinioStore } from "@/server/storage/minio";
import { MAX_JOB_REQUEST_BYTES, MAX_STT_UPLOAD_BYTES, validateSttUpload } from "@/server/jobs/upload-policy";

const maxRequestBytes = MAX_JOB_REQUEST_BYTES;
const workStatuses: readonly AttemptState[] = ["queued", "submitting", "submission-unknown", "running", "capturing", "completed", "partially-completed", "failed"];

function isWorkStatus(value: string): value is AttemptState {
  return workStatuses.includes(value as AttemptState);
}

async function boundedForm(request: Request): Promise<FormData> {
  if (!request.body) throw new Error("Missing request body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxRequestBytes) {
        await reader.cancel();
        throw new RangeError("Request is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  return new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: bytes }).formData();
}

export async function GET(request: Request) {
  try {
    const owner = await ownerId();
    const params = new URL(request.url).searchParams;
    const service = params.get("service");
    if (service !== "ocr" && service !== "stt") return Response.json({ error: "Invalid service." }, { status: 400 });
    const query = params.get("q") ?? "";
    const rawStatus = params.get("status");
    const rawLimit = params.get("limit") ?? "50";
    const rawCursor = params.get("cursor");
    if (query.length > 100) return Response.json({ error: "Search text is too long." }, { status: 400 });
    if (rawStatus !== null && rawStatus !== "all" && !isWorkStatus(rawStatus)) return Response.json({ error: "Invalid status filter." }, { status: 400 });
    if (!/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) return Response.json({ error: "Invalid page size." }, { status: 400 });
    const parsedCursor = rawCursor === null ? null : parseOwnedWorkCursor(rawCursor);
    if (rawCursor !== null && !parsedCursor) return Response.json({ error: "Invalid history cursor." }, { status: 400 });
    const page = await jobs.listOwnedWorks({
      ownerId: owner,
      service,
      query,
      status: rawStatus && rawStatus !== "all" ? rawStatus : undefined,
      limit: Number(rawLimit),
      cursor: parsedCursor ?? undefined,
    });
    return Response.json({ items: page.items.map(publicWork), nextCursor: page.nextCursor }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  let stage: UploadStage | undefined;
  try {
    const owner = await ownerId();
    let form: FormData;
    try { form = await boundedForm(request); }
    catch (error) { return Response.json({ error: error instanceof RangeError ? "Request is too large." : "Invalid upload." }, { status: error instanceof RangeError ? 413 : 400 }); }
    const service = form.get("service");
    const file = form.get("file");
    if ((service !== "ocr" && service !== "stt") || !(file instanceof File) || file.size === 0) return Response.json({ error: "Choose a valid file and service." }, { status: 400 });
    const allowDuplicate = form.get("allowDuplicate");
    if (allowDuplicate !== null && allowDuplicate !== "true") return Response.json({ error: "Invalid duplicate upload choice." }, { status: 400 });
    const maximum = service === "ocr" ? 20 * 1024 * 1024 : MAX_STT_UPLOAD_BYTES;
    if (file.size > maximum) return Response.json({ error: "File is too large." }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    let contentType = file.type || "application/octet-stream";
    if (service === "ocr") {
      const isPdf = Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-";
      const isPng = Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      if (!(isPdf || isPng || isJpeg)) return Response.json({ error: "OCR supports PDF, PNG, or JPEG files." }, { status: 400 });
      contentType = isPdf ? "application/pdf" : isPng ? "image/png" : "image/jpeg";
    } else {
      const validation = validateSttUpload({ filename: file.name, declaredContentType: contentType, bytes });
      if (validation.kind === "rejected") {
        const error = validation.reason === "invalid-mp4" ? "The MP4 file is invalid." : "Choose a supported audio or MP4 video file.";
        return Response.json({ error }, { status: 400 });
      }
      contentType = validation.contentType;
    }
    const workId = randomUUID() as WorkId;
    const key = `works/${workId}/original` as ObjectKey;
    const displayName = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 200) || "upload";
    const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
    const reservation = await jobs.beginUpload({
      workId,
      ownerId: owner,
      service,
      displayName,
      originalObjectKey: key,
      sourceSha256,
      sourceSize: file.size,
      contentType,
      allowDuplicate: allowDuplicate === "true",
    });
    if (reservation.kind === "duplicate") {
      return Response.json({ error: "duplicate-upload", duplicate: publicWork(reservation.work) }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    if (reservation.kind === "upload-in-progress") {
      return Response.json({ error: "duplicate-upload-in-progress" }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    stage = reservation.stage;
    const store = createMinioStore();
    if (!await jobs.publishOriginalObject(stage, () => store.put(key, bytes, contentType, { signal: AbortSignal.timeout(60000) }))) throw new Error("Upload lease expired");
    if (!await jobs.completeUpload(stage, newAttemptId())) throw new Error("Upload lease expired");
    stage = undefined;
    const work = await jobs.getOwnedWork({ workId, ownerId: owner });
    if (!work) throw new Error("Work unavailable after upload");
    return Response.json({ work: publicWork(work) }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (stage) await jobs.abandonUpload(stage).catch(() => undefined);
    return apiFailure(error);
  }
}
