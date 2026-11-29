import { DeleteObjectCommand, GetBucketVersioningCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import { isIP } from "node:net";
import { z } from "zod";

const configSchema = z.object({
  MINIO_ENDPOINT: z.string().min(1),
  MINIO_BUCKET: z.string().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
});

export type ObjectStore = {
  get(key: string, options?: { signal?: AbortSignal }): Promise<{ body: AsyncIterable<Uint8Array>; contentType: string; size: number | null } | null>;
  put(key: string, body: Uint8Array | AsyncIterable<Uint8Array>, contentType: string, options?: { signal?: AbortSignal }): Promise<void>;
  delete(key: string): Promise<{ physicallyDeleted: boolean }>;
};

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "$metadata" in error && typeof error.$metadata === "object" && error.$metadata !== null && "httpStatusCode" in error.$metadata && error.$metadata.httpStatusCode === 404;
}
function validateKey(key: string): void {
  if (!key || key.length > 512 || key.startsWith("/") || key.split("/").some((part) => !part || part === "." || part === "..")) throw new Error("Invalid storage key");
}

export function createMinioStore(env: Record<string, string | undefined> = process.env): ObjectStore {
  const config = configSchema.parse(env);
  const rawEndpoint = config.MINIO_ENDPOINT.includes("://") ? config.MINIO_ENDPOINT : `https://${config.MINIO_ENDPOINT}`;
  const endpoint = new URL(rawEndpoint);
  const host = endpoint.hostname.replace(/^\[|\]$/g, "");
  const parts = host.split(".").map(Number);
  const privateV4 = isIP(host) === 4 && (parts[0] === 10 || parts[0] === 127 || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31));
  if (endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash || !["http:", "https:"].includes(endpoint.protocol)) throw new Error("Invalid MinIO endpoint");
  if (endpoint.protocol === "http:" && !(privateV4 || host === "localhost" || host === "::1")) throw new Error("MinIO requires HTTPS outside the private network");
  const client = new S3Client({ endpoint: endpoint.href, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: config.MINIO_ACCESS_KEY, secretAccessKey: config.MINIO_SECRET_KEY } });
  const bucket = config.MINIO_BUCKET;
  return {
    async get(key, options) {
      validateKey(key);
      try {
        const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: options?.signal });
        if (!response.Body) throw new Error("Object response has no body");
        const body = response.Body instanceof Readable ? response.Body : Readable.from([await response.Body.transformToByteArray()]);
        return { body, contentType: response.ContentType ?? "application/octet-stream", size: response.ContentLength ?? null };
      } catch (error) { if (isMissing(error)) return null; throw error; }
    },
    async put(key, body, contentType, options) {
      validateKey(key);
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body instanceof Uint8Array ? body : Readable.from(body), ContentType: contentType, IfNoneMatch: "*" }), { abortSignal: options?.signal });
    },
    async delete(key) {
      validateKey(key);
      const versioning = await client.send(new GetBucketVersioningCommand({ Bucket: bucket }));
      if (versioning.Status === "Enabled" || versioning.Status === "Suspended") return { physicallyDeleted: false };
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      try { await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); return { physicallyDeleted: false }; }
      catch (error) { if (isMissing(error)) return { physicallyDeleted: true }; throw error; }
    },
  };
}
