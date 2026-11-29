import assert from "node:assert/strict";
import { test } from "node:test";
import type { UpstreamId } from "../../src/server/jobs/domain";
import { UpstreamHttpError } from "../../src/server/integrations/http";
import { createSttIntegration } from "../../src/server/integrations/stt";

const deleteToken = "synthetic-stt-delete-token-0123456789";
const upstreamId = "job-123" as UpstreamId;

test("STT deletion is absent unless a token is configured", () => {
  const integration = createSttIntegration({ STT_API_URL: "http://stt.example" }, async () => {
    throw new Error("unexpected request");
  });

  assert.equal(integration.delete, undefined);
});

test("STT deletion sends the bearer token only over HTTPS or a local/private origin", async () => {
  let requestUrl = "";
  let requestMethod = "";
  let authorization: string | null = null;
  const integration = createSttIntegration({ STT_API_URL: "http://192.168.1.22:8002", STT_DELETE_TOKEN: deleteToken }, async (input, init) => {
    requestUrl = String(input);
    requestMethod = init?.method ?? "GET";
    authorization = new Headers(init?.headers).get("authorization");
    return new Response(null, { status: 204 });
  });

  await integration.delete?.(upstreamId, new AbortController().signal);
  assert.equal(requestUrl, "http://192.168.1.22:8002/jobs/job-123");
  assert.equal(requestMethod, "DELETE");
  assert.equal(authorization, `Bearer ${deleteToken}`);

  assert.throws(
    () => createSttIntegration({ STT_API_URL: "http://stt.example", STT_DELETE_TOKEN: deleteToken }, async () => new Response(null, { status: 204 })),
    /requires HTTPS/,
  );
  assert.throws(
    () => createSttIntegration({ STT_API_URL: "http://stt.example", STT_DELETE_TOKEN: "too-short" }, async () => new Response(null, { status: 204 })),
    /Invalid STT delete token configuration/,
  );
});

test("STT deletion accepts only 204 as confirmation and does not leak token in errors", async (t) => {
  for (const status of [404, 405, 409, 503]) {
    await t.test(`HTTP ${status}`, async () => {
      const integration = createSttIntegration({ STT_API_URL: "https://stt.example", STT_DELETE_TOKEN: deleteToken }, async () => new Response(null, { status }));
      await assert.rejects(integration.delete?.(upstreamId, new AbortController().signal) as Promise<void>, (error: unknown) => {
        assert.ok(error instanceof UpstreamHttpError);
        assert.equal(error.status, status);
        assert.equal(error.message.includes(deleteToken), false);
        return true;
      });
    });
  }
});
