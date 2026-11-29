export class UpstreamHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Upstream responded with HTTP ${status}`);
    this.name = "UpstreamHttpError";
    this.status = status;
  }
}

export class UpstreamProtocolError extends Error {
  constructor() {
    super("Upstream response did not match its contract");
    this.name = "UpstreamProtocolError";
  }
}

export function parseServiceOrigin(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid upstream service URL");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.pathname !== "/" && url.pathname !== "") ||
    url.search ||
    url.hash
  ) {
    throw new Error("Invalid upstream service URL");
  }
  return new URL(url.origin);
}

export function safeFilename(value: string): string {
  const filename = value.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255);
  return filename || "upload";
}

export function uploadBlob(bytes: Uint8Array, contentType: string, filename: string): File {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new File([buffer], safeFilename(filename), { type: contentType });
}

export async function readBoundedBody(response: Response, maximumBytes: number): Promise<Uint8Array> {
  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > maximumBytes) {
    await response.body?.cancel();
    throw new UpstreamProtocolError();
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        throw new UpstreamProtocolError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function jsonResponse<T>(response: Response, schema: { parse(value: unknown): T }, maximumBytes = 32 * 1024 * 1024): Promise<T> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new UpstreamHttpError(response.status);
  }
  const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    await response.body?.cancel();
    throw new UpstreamProtocolError();
  }
  try {
    const bytes = await readBoundedBody(response, maximumBytes);
    return schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new UpstreamProtocolError();
  }
}

export function requestSignal(signal?: AbortSignal, timeoutMs = 30_000): AbortSignal {
  if (!signal) return AbortSignal.timeout(timeoutMs);
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
}
