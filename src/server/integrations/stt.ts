import { z } from "zod";
import { isIP } from "node:net";
import type { UpstreamId } from "../jobs/domain";
import type { SttIntegration, SttSnapshot, UploadPayload } from "./jobs";
import { jsonResponse, parseServiceOrigin, requestSignal, uploadBlob, readBoundedBody, UpstreamHttpError, UpstreamProtocolError } from "./http";

const jobIdSchema = z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
const acceptedSchema = z.object({ job_id: jobIdSchema, status: z.enum(["queued", "running", "succeeded", "failed"]) }).strict();
const statusSchema = z.object({
  id: jobIdSchema,
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  progress_percent: z.number().int().min(0).max(100),
  created_at: z.number().finite(),
  started_at: z.number().finite().nullable(),
  finished_at: z.number().finite().nullable(),
  updated_at: z.number().finite(),
  error: z.enum(["interrupted", "processing_failed", "model_load_failed"]).nullable(),
  error_message: z.string().nullable(),
  model: z.string(),
}).strict();
const MAX_JSON_BYTES = 32 * 1024 * 1024;

function validateDeleteTokenTransport(origin: URL, token: string | undefined): void {
  if (token === undefined) return;
  if (!/^[A-Za-z0-9._~+/-]+=*$/.test(token) || token.length < 32 || token.length > 4096) {
    throw new Error("Invalid STT delete token configuration");
  }
  if (origin.protocol === "https:") return;

  const host = origin.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const octets = host.split(".").map(Number);
  const privateIpv4 = isIP(host) === 4 && (
    octets[0] === 10 || octets[0] === 127 ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
  );
  if (host !== "localhost" && host !== "::1" && !privateIpv4) {
    throw new Error("STT delete token requires HTTPS outside localhost or a private IPv4 address");
  }
}

function uploadForm(file: UploadPayload): FormData {
  const form = new FormData();
  form.set("file", uploadBlob(file.bytes, file.contentType, file.filename));
  form.set("model", "turbo");
  return form;
}

export function createSttIntegration(
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): SttIntegration {
  const origin = parseServiceOrigin(env.STT_API_URL ?? "http://192.168.1.112:8002");
  const deleteToken = env.STT_DELETE_TOKEN;
  validateDeleteTokenTransport(origin, deleteToken);
  const endpoint = (path: string) => new URL(path, origin);

  async function json<T>(path: string, schema: { parse(value: unknown): T }, signal: AbortSignal): Promise<T> {
    const response = await fetcher(endpoint(path), {
      cache: "no-store",
      redirect: "error",
      signal: requestSignal(signal),
    });
    return jsonResponse(response, schema, MAX_JSON_BYTES);
  }

  const integration: SttIntegration = {
    async submit(file, signal) {
      const response = await fetcher(endpoint("/jobs"), {
        method: "POST",
        body: uploadForm(file),
        cache: "no-store",
        redirect: "error",
        signal: requestSignal(signal, 60_000),
      });
      const accepted = await jsonResponse(response, acceptedSchema, MAX_JSON_BYTES);
      return accepted.job_id as UpstreamId;
    },
    async status(upstreamId, signal) {
      const value = await json(`/jobs/${encodeURIComponent(upstreamId)}`, statusSchema, signal);
      if (value.id !== upstreamId) throw new UpstreamProtocolError();
      return { status: value.status } satisfies SttSnapshot;
    },
    async result(upstreamId, signal) {
      const response = await fetcher(endpoint(`/jobs/${encodeURIComponent(upstreamId)}/result?format=json`), {
        cache: "no-store",
        redirect: "error",
        signal: requestSignal(signal, 60_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new UpstreamHttpError(response.status);
      }
      if (response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
        await response.body?.cancel();
        throw new UpstreamProtocolError();
      }
      const bytes = await readBoundedBody(response, MAX_JSON_BYTES);
      try {
        return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      } catch {
        throw new UpstreamProtocolError();
      }
    },
  };

  if (deleteToken !== undefined) {
    integration.delete = async (upstreamId, signal) => {
      const response = await fetcher(endpoint(`/jobs/${encodeURIComponent(upstreamId)}`), {
        method: "DELETE",
        headers: { authorization: `Bearer ${deleteToken}` },
        cache: "no-store",
        redirect: "error",
        signal: requestSignal(signal),
      });
      if (response.status !== 204) {
        await response.body?.cancel();
        throw new UpstreamHttpError(response.status);
      }
    };
  }

  return integration;
}
