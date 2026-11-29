import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";
import { createOcrIntegration } from "../../src/server/integrations/ocr";
import type { UpstreamId } from "../../src/server/jobs/domain";

loadEnvConfig(process.cwd());

test("OCR accepts and processes a synthetic image", { skip: process.env.TEST_OCR_ALLOW_LIVE !== "1", timeout: 90000 }, async () => {
  let createdId: UpstreamId | undefined;
  const trackedFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (init?.method === "POST" && response.ok) {
      const body: unknown = await response.clone().json();
      if (body && typeof body === "object" && "id" in body && typeof body.id === "string") createdId = body.id as UpstreamId;
    }
    return response;
  };
  const ocr = createOcrIntegration(process.env, trackedFetch);
  const signal = AbortSignal.timeout(80000);
  try {
    const bytes = await readFile("tests/fixtures/ocr-sample.png");
    const job = await ocr.submit({ bytes, filename: "synthetic.png", contentType: "image/png" }, signal);
    let status = job.status;
    while (status === "queued" || status === "processing") {
      await delay(2000, undefined, { signal });
      status = (await ocr.status(job.upstreamId, signal)).status;
    }
    assert.ok(status === "completed" || status === "partially_completed", `OCR ended with ${status}`);
    const capture = await ocr.pages(job.upstreamId, signal);
    assert.ok(capture.pages.length > 0);
  } finally {
    if (createdId) await ocr.delete(createdId, AbortSignal.timeout(10000));
  }
});
