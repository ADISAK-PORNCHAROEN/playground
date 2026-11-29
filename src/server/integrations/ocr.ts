import { z } from "zod";
import type { OcrCapture, OcrJobStatus, OcrPage, UpstreamId } from "../jobs/domain";
import type { OcrCapabilities, OcrIntegration, OcrPageImage, OcrSnapshot, OcrSubmission, UploadPayload } from "./jobs";
import { jsonResponse, parseServiceOrigin, requestSignal, uploadBlob, readBoundedBody, UpstreamHttpError, UpstreamProtocolError } from "./http";

const jobStatusSchema = z.enum(["queued", "processing", "completed", "partially_completed", "failed"]);
const capabilitiesSchema = z.object({
  supported_media_types: z.array(z.string().min(1)).min(1),
  max_upload_bytes: z.number().int().positive(),
  job_ttl_seconds: z.number().int().positive(),
}).passthrough();
const jobSchema = z.object({
  id: z.string().uuid(),
  status: jobStatusSchema,
  expires_at: z.string().refine((value) => Number.isFinite(Date.parse(value))),
}).passthrough();
const pageSchema = z.object({
  page_number: z.number().int().positive(),
  status: z.enum(["pending", "processing", "completed", "failed"]),
  has_text: z.boolean().nullable().optional(),
  original_text: z.string().nullable().optional(),
  lines: z.array(z.object({
    text: z.string(),
    confidence: z.number().finite(),
    box: z.object({ x1: z.number().finite(), y1: z.number().finite(), x2: z.number().finite(), y2: z.number().finite() }),
  }).passthrough()).nullable().optional(),
  image_size: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable().optional(),
  error: z.object({ code: z.string(), message: z.string() }).nullable().optional(),
  ocr_duration_ms: z.number().finite().nullable(),
  image_url: z.string(),
}).passthrough();
const pagesSchema = z.object({ pages: z.array(pageSchema) }).passthrough();

const MAX_JSON_BYTES = 32 * 1024 * 1024;
const MAX_PAGE_IMAGE_BYTES = 32 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function statusFromWire(value: z.infer<typeof jobStatusSchema>): OcrJobStatus {
  return value;
}

function dateFromWire(value: string): Date {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new UpstreamProtocolError();
  return date;
}

function uploadForm(file: UploadPayload): FormData {
  const form = new FormData();
  form.set("file", uploadBlob(file.bytes, file.contentType, file.filename));
  return form;
}

export function createOcrIntegration(
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): OcrIntegration {
  const origin = parseServiceOrigin(env.OCR_API_URL ?? "http://192.168.1.112:8001");
  const endpoint = (path: string) => new URL(path, origin);
  const json = async <T>(path: string, schema: { parse(value: unknown): T }, options: { method?: string; body?: BodyInit; signal: AbortSignal }) => {
    const response = await fetcher(endpoint(path), {
      method: options.method ?? "GET",
      body: options.body,
      cache: "no-store",
      redirect: "error",
      signal: requestSignal(options.signal),
    });
    return jsonResponse(response, schema, MAX_JSON_BYTES);
  };

  const getStatus = async (upstreamId: UpstreamId, signal: AbortSignal): Promise<OcrSnapshot> => {
    const value = await json(`/api/v1/ocr/jobs/${encodeURIComponent(upstreamId)}`, jobSchema, { signal });
    return { status: statusFromWire(value.status), expiresAt: dateFromWire(value.expires_at) };
  };

  return {
    async capabilities(signal) {
      const value = await json("/api/v1/ocr/capabilities", capabilitiesSchema, { signal });
      return {
        supportedMediaTypes: value.supported_media_types,
        maxUploadBytes: value.max_upload_bytes,
        jobTtlSeconds: value.job_ttl_seconds,
      } satisfies OcrCapabilities;
    },
    async submit(file, signal) {
      const value = await json("/api/v1/ocr/jobs", jobSchema, { method: "POST", body: uploadForm(file), signal });
      return {
        upstreamId: value.id as UpstreamId,
        status: statusFromWire(value.status),
        expiresAt: dateFromWire(value.expires_at),
      } satisfies OcrSubmission;
    },
    async status(upstreamId, signal) {
      return getStatus(upstreamId, signal);
    },
    async pages(upstreamId, signal) {
      const snapshot = await getStatus(upstreamId, signal);
      if (snapshot.status !== "completed" && snapshot.status !== "partially_completed") throw new UpstreamProtocolError();
      const value = await json(`/api/v1/ocr/jobs/${encodeURIComponent(upstreamId)}/pages`, pagesSchema, { signal });
      const pages = value.pages as OcrPage[];
      const status = snapshot.status === "partially_completed" || pages.some((page) => page.status === "failed") ? "partially_completed" : "completed";
      return { status, pages } satisfies OcrCapture;
    },
    async pageImage(upstreamId, pageNumber, signal) {
      if (!Number.isInteger(pageNumber) || pageNumber < 1) throw new Error("Invalid OCR page number");
      const response = await fetcher(endpoint(`/api/v1/ocr/jobs/${encodeURIComponent(upstreamId)}/pages/${pageNumber}/image`), {
        cache: "no-store",
        redirect: "error",
        signal: requestSignal(signal),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new UpstreamHttpError(response.status);
      }
      const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!contentType || !ALLOWED_IMAGE_TYPES.has(contentType)) {
        await response.body?.cancel();
        throw new UpstreamProtocolError();
      }
      return { bytes: await readBoundedBody(response, MAX_PAGE_IMAGE_BYTES), contentType } satisfies OcrPageImage;
    },
    async delete(upstreamId, signal) {
      const response = await fetcher(endpoint(`/api/v1/ocr/jobs/${encodeURIComponent(upstreamId)}`), {
        method: "DELETE",
        cache: "no-store",
        redirect: "error",
        signal: requestSignal(signal),
      });
      if (response.status !== 204) {
        await response.body?.cancel();
        throw new UpstreamHttpError(response.status);
      }
    },
  };
}
