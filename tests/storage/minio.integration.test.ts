import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CreateBucketCommand, DeleteBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { createMinioStore } from "../../src/server/storage/minio";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

test("rejects unsafe external HTTP and invalid configuration", () => {
  assert.throws(() => createMinioStore({ MINIO_ENDPOINT: "http://example.com", MINIO_BUCKET: "test-bucket", MINIO_ACCESS_KEY: "a", MINIO_SECRET_KEY: "b" }), /HTTPS/);
  assert.throws(() => createMinioStore({}), /Invalid/);
});

test("stores and removes an isolated object in a new MinIO test bucket", { skip: process.env.TEST_MINIO_ALLOW_CREATE !== "1" }, async () => {
  const raw = process.env.MINIO_ENDPOINT ?? "";
  const endpoint = raw.includes("://") ? raw : `https://${raw}`;
  const bucket = `playground-e2e-${randomUUID().slice(0, 12)}`;
  const client = new S3Client({ endpoint, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY ?? "", secretAccessKey: process.env.MINIO_SECRET_KEY ?? "" } });
  const store = createMinioStore({ ...process.env, MINIO_ENDPOINT: endpoint, MINIO_BUCKET: bucket });
  let created = false;
  let objectCreated = false;
  const key = `tests/${randomUUID()}/sample.txt`;
  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket })); created = true;
    await store.put(key, new TextEncoder().encode("synthetic fixture"), "text/plain"); objectCreated = true;
    await assert.rejects(() => store.put(key, new TextEncoder().encode("replacement"), "text/plain"));
    const object = await store.get(key);
    assert.ok(object);
    const chunks: Uint8Array[] = [];
    for await (const chunk of object.body) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString("utf8"), "synthetic fixture");
    assert.equal(object.contentType, "text/plain");
    assert.deepEqual(await store.delete(key), { physicallyDeleted: true }); objectCreated = false;
    assert.equal(await store.get(key), null);
  } finally {
    if (objectCreated) await store.delete(key);
    if (created) await client.send(new DeleteBucketCommand({ Bucket: bucket }));
    client.destroy();
  }
});
