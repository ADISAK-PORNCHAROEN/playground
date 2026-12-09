import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ObjectStore } from "../../src/server/storage/minio";
import type { AttemptId, ClaimedAttempt, ObjectKey, UpstreamId, WorkId, WorkerId } from "../../src/server/jobs/domain";
import type { ClaimedDeletion, CleanupStatus } from "../../src/server/jobs/repository-types";
import type { OcrIntegration, SttIntegration } from "../../src/server/integrations/jobs";
import { UpstreamHttpError } from "../../src/server/integrations/http";
import { createOcrIntegration } from "../../src/server/integrations/ocr";
import { createSttIntegration } from "../../src/server/integrations/stt";
import { createWorker } from "../../src/worker/runner";

const source = new Uint8Array([1, 2, 3, 4]);
const sourceHash = createHash("sha256").update(source).digest("hex");

function claimed(state: "queued" | "running" | "capturing", service: "ocr" | "stt" = "ocr"): ClaimedAttempt {
  const base = {
    workId: randomUUID() as WorkId,
    attemptId: randomUUID() as AttemptId,
    attemptNo: 1,
    service,
    retryCount: 0,
    displayName: service === "ocr" ? "synthetic.pdf" : "synthetic.wav",
    originalObjectKey: `private/${randomUUID()}` as ObjectKey,
    sourceSha256: sourceHash,
    contentType: service === "ocr" ? "application/pdf" : "audio/wav",
    sourceSize: source.byteLength,
    lease: { workerId: "worker-test" as WorkerId, generation: BigInt(1), expiresAt: new Date(Date.now() + 120_000) },
  };
  if (state === "queued") return { ...base, state };
  return { ...base, state, upstreamId: "upstream-1" as UpstreamId, upstreamExpiresAt: new Date(Date.now() + 3_600_000) };
}

function makeObjectStore(options: { imageKey?: ObjectKey; sourceKey?: ObjectKey; sourceBytes?: Uint8Array; deleteConfirmed?: boolean; contentType?: string } = {}) {
  const stored = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const puts: string[] = [];
  const deletes: string[] = [];
  if (options.sourceKey && options.sourceBytes) stored.set(options.sourceKey, { bytes: options.sourceBytes, contentType: "application/pdf" });
  const objects: ObjectStore = {
    async get(key) {
      if (key !== options.imageKey && key !== options.sourceKey) {
        return { body: (async function* () { yield source; })(), contentType: options.contentType ?? "application/pdf", size: source.byteLength };
      }
      const value = stored.get(key);
      return value ? { body: (async function* () { yield value.bytes; })(), contentType: value.contentType, size: value.bytes.byteLength } : null;
    },
    async put(key, body, contentType) {
      const chunks: Uint8Array[] = [];
      if (body instanceof Uint8Array) chunks.push(body);
      else for await (const chunk of body) chunks.push(chunk);
      const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      stored.set(key, { bytes, contentType });
      puts.push(key);
    },
    async delete(key) {
      deletes.push(key);
      if (options.deleteConfirmed ?? true) stored.delete(key);
      return { physicallyDeleted: options.deleteConfirmed ?? true };
    },
  };
  return { objects, stored, puts, deletes };
}

function makeOcr(overrides: Partial<OcrIntegration> = {}): OcrIntegration {
  return {
    async capabilities() { return { supportedMediaTypes: ["application/pdf"], maxUploadBytes: 20 * 1024 * 1024, jobTtlSeconds: 3600 }; },
    async submit() { return { upstreamId: "upstream-1" as UpstreamId, status: "queued", expiresAt: new Date(Date.now() + 3_600_000) }; },
    async status() { return { status: "processing", expiresAt: new Date(Date.now() + 3_600_000) }; },
    async pages() { return { status: "completed", pages: [] }; },
    async pageImage() { return { bytes: new Uint8Array([9, 8, 7]), contentType: "image/png" }; },
    async delete() {},
    ...overrides,
  };
}

const stt: SttIntegration = {
  async submit() { return "stt-upstream" as UpstreamId; },
  async status() { return { status: "running" }; },
  async result() { return { segments: [] }; },
};

test("resumed STT polling reuses its upstream job and treats a 404 as expired", async () => {
  for (const missing of [false, true]) {
    const claim = claimed("running", "stt");
    assert.equal(claim.state, "running");
    let available = true;
    let submitted = 0;
    let polled: UpstreamId | undefined;
    let failure: string | undefined;
    let scheduled = false;
    const repository = {
      async claimDeletion() { return null; },
      async claimNext() { if (!available) return null; available = false; return claim; },
      async renewAttemptLease() { return true; },
      async scheduleNextPoll() { scheduled = true; return true; },
      async markAttemptFailed(_claim: ClaimedAttempt, code: string) { failure = code; return true; },
    };
    const integration: SttIntegration = {
      ...stt,
      async submit() { submitted++; return "unexpected" as UpstreamId; },
      async status(id) { polled = id; if (missing) throw new UpstreamHttpError(404); return { status: "running" }; },
    };
    await createWorker(dependencies(repository, makeObjectStore().objects, makeOcr(), integration)).runOnce();
    assert.equal(polled, claim.upstreamId);
    assert.equal(submitted, 0);
    assert.equal(failure, missing ? "upstream-expired" : undefined);
    assert.equal(scheduled, !missing);
  }
});

function dependencies(repository: Record<string, unknown>, objects: ObjectStore, ocr: OcrIntegration, sttIntegration: SttIntegration = stt) {
  return {
    repository: repository as unknown as Parameters<typeof createWorker>[0]["repository"],
    objects,
    ocr,
    stt: sttIntegration,
    leaseMs: 120_000,
    cleanupLeaseMs: 120_000,
    pollIntervalMs: 100,
    idleIntervalMs: 10,
  };
}

test("an ambiguous submission is not submitted a second time", async () => {
  const claim = claimed("queued");
  let state = "queued";
  let submissions = 0;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { return state === "queued" ? claim : null; },
    async renewAttemptLease() { return true; },
    async markSubmissionStarted() { state = "submitting"; return true; },
    async markSubmissionUnknown() { state = "submission-unknown"; return true; },
  };
  const ocr = makeOcr({ async submit() { submissions += 1; throw new Error("connection timed out after request write"); } });
  const worker = createWorker(dependencies(repository, makeObjectStore().objects, ocr));

  assert.equal(await worker.runOnce(), "processed");
  assert.equal(await worker.runOnce(), "idle");
  assert.equal(state, "submission-unknown");
  assert.equal(submissions, 1);
});

test("STT submits the retained audio with turbo and does not retry an ambiguous submission", async () => {
  const claim = claimed("queued", "stt");
  let state = "queued";
  let submissions = 0;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { return state === "queued" ? claim : null; },
    async renewAttemptLease() { return true; },
    async markSubmissionStarted() { state = "submitting"; return true; },
    async markSubmissionUnknown() { state = "submission-unknown"; return true; },
  };
  const sttIntegration = createSttIntegration({ STT_API_URL: "https://stt.example" }, async (input, init) => {
    submissions += 1;
    assert.equal(new URL(String(input)).pathname, "/jobs");
    assert.equal(init?.method, "POST");
    const form = init?.body as FormData;
    assert.equal(form.get("model"), "turbo");
    const file = form.get("file");
    assert.ok(file instanceof File);
    assert.equal(file.name, "synthetic.wav");
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), source);
    return new Response("upstream may have accepted this request", { status: 429 });
  });
  const worker = createWorker(dependencies(repository, makeObjectStore({ contentType: "audio/wav" }).objects, makeOcr(), sttIntegration));

  assert.equal(await worker.runOnce(), "processed");
  assert.equal(await worker.runOnce(), "idle");
  assert.equal(state, "submission-unknown");
  assert.equal(submissions, 1);
});

test("source integrity mismatch fails before the provider receives the upload", async () => {
  const claim = claimed("queued");
  const storedBytes = new Uint8Array([4, 3, 2, 1]);
  const baseStore = makeObjectStore().objects;
  const objects: ObjectStore = {
    async get() {
      return { body: (async function* () { yield storedBytes; })(), contentType: "application/pdf", size: storedBytes.byteLength };
    },
    put: baseStore.put.bind(baseStore),
    delete: baseStore.delete.bind(baseStore),
  };
  let failure: string | undefined;
  let submissions = 0;
  let available = true;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { if (!available) return null; available = false; return claim; },
    async renewAttemptLease() { return true; },
    async markAttemptFailed(_claim: ClaimedAttempt, code: string) { failure = code; return true; },
  };
  const ocr = makeOcr({ async submit() { submissions += 1; return { upstreamId: "unexpected" as UpstreamId, status: "queued", expiresAt: new Date() }; } });
  const worker = createWorker(dependencies(repository, objects, ocr));

  await worker.runOnce();
  assert.equal(failure, "source-integrity-check-failed");
  assert.equal(submissions, 0);
});

async function runOcrSubmissionFailure(submissionResponse: () => Promise<Response>) {
  const claim = claimed("queued");
  let state = "queued";
  let unknownCount = 0;
  let rejectedCount = 0;
  let submissions = 0;
  let available = true;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { if (!available) return null; available = false; return claim; },
    async renewAttemptLease() { return true; },
    async markSubmissionStarted() { state = "submitting"; return true; },
    async markSubmissionRejected() { rejectedCount += 1; state = "failed"; return true; },
    async markSubmissionUnknown() { unknownCount += 1; state = "submission-unknown"; return true; },
  };
  const ocr = createOcrIntegration({ OCR_API_URL: "http://ocr.invalid" }, async (input) => {
    if (String(input).endsWith("/capabilities")) {
      return new Response(JSON.stringify({ supported_media_types: ["application/pdf"], max_upload_bytes: 20 * 1024 * 1024, job_ttl_seconds: 3600 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    submissions += 1;
    return submissionResponse();
  });
  const worker = createWorker(dependencies(repository, makeObjectStore().objects, ocr));

  await worker.runOnce();
  await worker.runOnce();
  return { state, unknownCount, rejectedCount, submissions };
}

test("a definite 422 provider rejection is recorded as rejected instead of submission-unknown", async () => {
  const outcome = await runOcrSubmissionFailure(async () => new Response("invalid file", { status: 422 }));
  assert.equal(outcome.state, "failed");
  assert.equal(outcome.rejectedCount, 1);
  assert.equal(outcome.unknownCount, 0);
  assert.equal(outcome.submissions, 1);
});

test("a timeout and a 429 after submission remain unresolved to avoid duplicate upstream jobs", async (t) => {
  const cases: Array<{ name: string; response: () => Promise<Response> }> = [
    { name: "request timeout", response: async () => { throw new DOMException("request timed out", "TimeoutError"); } },
    { name: "rate limited response", response: async () => new Response("rate limited", { status: 429 }) },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const outcome = await runOcrSubmissionFailure(scenario.response);
      assert.equal(outcome.state, "submission-unknown");
      assert.equal(outcome.unknownCount, 1);
      assert.equal(outcome.rejectedCount, 0);
      assert.equal(outcome.submissions, 1);
    });
  }
});

test("OCR capture stores attempt-scoped images and removes provider URLs from saved results", async () => {
  const claim = claimed("capturing");
  const pages = [
    { page_number: 1, status: "completed" as const, has_text: true, original_text: "hello", ocr_duration_ms: 10, image_url: "http://internal/provider/page/1" },
    { page_number: 2, status: "failed" as const, has_text: false, error: { code: "ocr-failed", message: "synthetic failure" }, ocr_duration_ms: null, image_url: "http://internal/provider/page/2" },
  ];
  const imageKey = `works/${claim.workId}/attempts/${claim.attemptId}/ocr/pages/1/image` as ObjectKey;
  const storage = makeObjectStore({ imageKey });
  const completed: Array<{ state: string; result: unknown }> = [];
  let claimAvailable = true;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { if (!claimAvailable) return null; claimAvailable = false; return claim; },
    async renewAttemptLease() { return true; },
    async registerResultObject() { return true; },
    async publishResultObject(_claim: ClaimedAttempt, _key: ObjectKey, write: () => Promise<void>) { await write(); return true; },
    async completeAttempt(_claim: ClaimedAttempt, state: string, result: unknown) { completed.push({ state, result }); return true; },
  };
  const ocr = makeOcr({ async pages() { return { status: "partially_completed", pages }; } });
  const worker = createWorker(dependencies(repository, storage.objects, ocr));

  await worker.runOnce();
  assert.deepEqual(storage.puts, [imageKey]);
  assert.equal(completed[0]?.state, "partially-completed");
  const result = completed[0]?.result as { pages: Array<Record<string, unknown>> };
  assert.equal(result.pages[0].imageObjectKey, imageKey);
  assert.equal("image_url" in result.pages[0], false);
  assert.equal(result.pages[1].imageObjectKey, null);
});

test("a worker persists completed OCR pages before the provider result expires", async () => {
  const expiresAt = Date.now() + 10_000;
  const runningClaim = { ...claimed("running"), upstreamExpiresAt: new Date(expiresAt) };
  const captureClaim = { ...runningClaim, state: "capturing" } as ClaimedAttempt;
  const imageKey = `works/${runningClaim.workId}/attempts/${runningClaim.attemptId}/ocr/pages/1/image` as ObjectKey;
  const storage = makeObjectStore({ imageKey });
  let state: "running" | "capturing" = "running";
  let providerResultAvailable = true;
  let completed: { state: string; result: unknown } | undefined;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { return state === "running" ? runningClaim : captureClaim; },
    async renewAttemptLease() { return true; },
    async markCapturing() { state = "capturing"; return true; },
    async registerResultObject() { return true; },
    async publishResultObject(_claim: ClaimedAttempt, key: ObjectKey, write: () => Promise<void>) { await write(); return storage.stored.has(key); },
    async completeAttempt(_claim: ClaimedAttempt, finalState: string, result: unknown) { completed = { state: finalState, result }; return true; },
  };
  const ocr = makeOcr({
    async status() {
      return { status: "completed", expiresAt: new Date(expiresAt) };
    },
    async pages() {
      assert.equal(providerResultAvailable, true);
      assert.ok(Date.now() < expiresAt);
      return { status: "completed", pages: [{ page_number: 1, status: "completed", original_text: "synthetic text", ocr_duration_ms: 10, image_url: "http://provider.invalid/page/1" }] };
    },
    async pageImage() {
      assert.equal(providerResultAvailable, true);
      assert.ok(Date.now() < expiresAt);
      return { bytes: new Uint8Array([9, 8, 7]), contentType: "image/png" };
    },
  });
  const worker = createWorker(dependencies(repository, storage.objects, ocr));

  await worker.runOnce();
  assert.equal(state, "capturing");
  await worker.runOnce();
  providerResultAvailable = false;
  assert.equal(completed?.state, "completed");
  const result = completed?.result as { pages: Array<Record<string, unknown>> };
  assert.equal(result.pages[0]?.original_text, "synthetic text");
  assert.equal(result.pages[0]?.imageObjectKey, imageKey);
  assert.deepEqual(storage.stored.get(imageKey)?.bytes, new Uint8Array([9, 8, 7]));
});

test("an expired OCR job fails visibly while its source remains available", async () => {
  const claim = claimed("running");
  const storage = makeObjectStore({ sourceKey: claim.originalObjectKey, sourceBytes: source });
  let failure: string | undefined;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { return claim; },
    async renewAttemptLease() { return true; },
    async markAttemptFailed(_claim: ClaimedAttempt, code: string) { failure = code; return true; },
  };
  const ocr = makeOcr({ async status() { throw new UpstreamHttpError(404); } });
  const worker = createWorker(dependencies(repository, storage.objects, ocr));

  await worker.runOnce();
  assert.equal(failure, "upstream-expired");
  const retained = await storage.objects.get(claim.originalObjectKey);
  assert.ok(retained);
  const retainedChunks: Uint8Array[] = [];
  for await (const chunk of retained.body) retainedChunks.push(chunk);
  assert.deepEqual(retainedChunks, [source]);
  assert.deepEqual(storage.deletes, []);
});

test("a tombstone prevents a stale capture claim from publishing an image or result", async () => {
  const claim = claimed("capturing");
  const storage = makeObjectStore();
  let completed = false;
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { return claim; },
    async renewAttemptLease() { return false; },
    async registerResultObject() { return false; },
    async publishResultObject(_claim: ClaimedAttempt, _key: ObjectKey, write: () => Promise<void>) { await write(); return true; },
    async completeAttempt() { completed = true; return true; },
  };
  const ocr = makeOcr({ async pages() { return { status: "completed", pages: [{ page_number: 1, status: "completed", ocr_duration_ms: 10, image_url: "http://internal/provider/page/1" }] }; } });
  const worker = createWorker(dependencies(repository, storage.objects, ocr));

  await worker.runOnce();
  assert.deepEqual(storage.puts, []);
  assert.equal(completed, false);
});

test("a temporary capture failure retries capture without resubmitting the file", async () => {
  const claim = claimed("capturing");
  let claimAvailable = true;
  let submissions = 0;
  const failures: Array<{ code: string; retries: number; delay: number }> = [];
  const repository = {
    async claimDeletion() { return null; },
    async claimNext() { if (!claimAvailable) return null; claimAvailable = false; return claim; },
    async renewAttemptLease() { return true; },
    async recordTransientFailure(_claim: ClaimedAttempt, code: string, retries: number, delay: number) { failures.push({ code, retries, delay }); return true; },
  };
  const ocr = makeOcr({
    async pages() { throw new Error("provider temporarily unavailable"); },
    async submit() { submissions += 1; return { upstreamId: "unexpected" as UpstreamId, status: "queued", expiresAt: new Date() }; },
  });
  const worker = createWorker(dependencies(repository, makeObjectStore().objects, ocr));

  await worker.runOnce();
  assert.equal(submissions, 0);
  assert.equal(failures[0]?.code, "capture-unavailable");
  assert.equal(failures[0]?.retries, 8);
  assert.ok((failures[0]?.delay ?? 0) > 0);
});

test("storage deletion stays pending when the object store cannot confirm physical removal", async () => {
  const deletion: ClaimedDeletion = {
    workId: randomUUID() as WorkId,
    originalObjectKey: `private/${randomUUID()}` as ObjectKey,
    attempts: [],
    lease: { workerId: "worker-test" as WorkerId, generation: BigInt(2), expiresAt: new Date(Date.now() + 120_000) },
  };
  const storage = makeObjectStore({ deleteConfirmed: false });
  const outcomes: Array<{ storageConfirmed: boolean; retryAfterMs: number; errorCode?: string }> = [];
  const repository = {
    async claimDeletion() { return deletion; },
    async renewDeletionLease() { return true; },
    async markUpstreamCleanup() { return true; },
    async finishDeletionSweep(_claim: ClaimedDeletion, value: { storageConfirmed: boolean; retryAfterMs: number; errorCode?: string }) { outcomes.push(value); return true; },
    async claimNext() { throw new Error("cleanup should be claimed before a new attempt"); },
  };
  const worker = createWorker(dependencies(repository, storage.objects, makeOcr()));

  await worker.runOnce();
  assert.equal(outcomes[0]?.storageConfirmed, false);
  assert.equal(outcomes[0]?.errorCode, "storage-delete-unconfirmed");
});

function sttDeletionClaim(status: CleanupStatus = "pending", cleanupAttempts = 0): ClaimedDeletion {
  return {
    workId: randomUUID() as WorkId,
    originalObjectKey: null,
    attempts: [{
      attemptId: randomUUID() as AttemptId,
      service: "stt",
      state: "running",
      upstreamId: "stt-job-1" as UpstreamId,
      upstreamCleanupStatus: status,
      upstreamCleanupAttempts: cleanupAttempts,
      resultObjectKeys: [],
    }],
    lease: { workerId: "worker-test" as WorkerId, generation: BigInt(3), expiresAt: new Date(Date.now() + 120_000) },
  };
}

test("STT cleanup keeps 409 pending and retries until a 204 confirms deletion", async () => {
  let cleanupStatus: CleanupStatus = "pending";
  let cleanupAttempts = 0;
  let responseIndex = 0;
  const responseStatuses = [409, 204];
  const marked: CleanupStatus[] = [];
  const repository = {
    async claimDeletion() { return sttDeletionClaim(cleanupStatus, cleanupAttempts); },
    async renewDeletionLease() { return true; },
    async markUpstreamCleanup(_claim: ClaimedDeletion, _attemptId: AttemptId, status: CleanupStatus) {
      cleanupStatus = status;
      marked.push(status);
      if (status === "pending") cleanupAttempts += 1;
      return true;
    },
    async finishDeletionSweep() { return true; },
    async claimNext() { return null; },
  };
  const sttIntegration = createSttIntegration({ STT_API_URL: "https://stt.example", STT_DELETE_TOKEN: "synthetic-stt-delete-token-0123456789" }, async () => {
    const status = responseStatuses[responseIndex++];
    return new Response(null, { status });
  });
  const worker = createWorker(dependencies(repository, makeObjectStore().objects, makeOcr(), sttIntegration));

  await worker.runOnce();
  assert.equal(cleanupStatus, "pending");
  await worker.runOnce();
  assert.equal(cleanupStatus, "confirmed");
  assert.deepEqual(marked, ["pending", "confirmed"]);
  assert.equal(responseIndex, 2);
});

test("STT cleanup without a token or endpoint support remains honestly unsupported", async () => {
  let cleanupStatus: CleanupStatus = "pending";
  let requests = 0;
  const repository = {
    async claimDeletion() { return sttDeletionClaim(); },
    async renewDeletionLease() { return true; },
    async markUpstreamCleanup(_claim: ClaimedDeletion, _attemptId: AttemptId, status: CleanupStatus) { cleanupStatus = status; return true; },
    async finishDeletionSweep() { return true; },
    async claimNext() { return null; },
  };
  const sttIntegration = createSttIntegration({ STT_API_URL: "https://stt.example" }, async () => {
    requests += 1;
    return new Response(null, { status: 204 });
  });
  const worker = createWorker(dependencies(repository, makeObjectStore().objects, makeOcr(), sttIntegration));

  await worker.runOnce();
  assert.equal(cleanupStatus, "unsupported");
  assert.equal(requests, 0);
});

test("STT 404 stays unknown and 405 is marked unsupported", async (t) => {
  for (const scenario of [{ status: 404, expected: "unknown" }, { status: 405, expected: "unsupported" }] as const) {
    await t.test(`HTTP ${scenario.status}`, async () => {
      let cleanupStatus: CleanupStatus = "pending";
      const repository = {
        async claimDeletion() { return sttDeletionClaim(); },
        async renewDeletionLease() { return true; },
        async markUpstreamCleanup(_claim: ClaimedDeletion, _attemptId: AttemptId, status: CleanupStatus) { cleanupStatus = status; return true; },
        async finishDeletionSweep() { return true; },
        async claimNext() { return null; },
      };
      const sttIntegration = createSttIntegration({ STT_API_URL: "https://stt.example", STT_DELETE_TOKEN: "synthetic-stt-delete-token-0123456789" }, async () => new Response(null, { status: scenario.status }));
      const worker = createWorker(dependencies(repository, makeObjectStore().objects, makeOcr(), sttIntegration));

      await worker.runOnce();
      assert.equal(cleanupStatus, scenario.expected);
    });
  }
});

test("STT timeout and 503 cleanup failures remain pending and are never marked confirmed", async (t) => {
  const cases: Array<{ name: string; fetcher: typeof fetch }> = [
    { name: "timeout", fetcher: async () => { throw new DOMException("request timed out", "TimeoutError"); } },
    { name: "service unavailable", fetcher: async () => new Response(null, { status: 503 }) },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      let cleanupStatus: CleanupStatus = "pending";
      const repository = {
        async claimDeletion() { return sttDeletionClaim(); },
        async renewDeletionLease() { return true; },
        async markUpstreamCleanup(_claim: ClaimedDeletion, _attemptId: AttemptId, status: CleanupStatus) { cleanupStatus = status; return true; },
        async finishDeletionSweep() { return true; },
        async claimNext() { return null; },
      };
      const sttIntegration = createSttIntegration({ STT_API_URL: "https://stt.example", STT_DELETE_TOKEN: "synthetic-stt-delete-token-0123456789" }, scenario.fetcher);
      const worker = createWorker(dependencies(repository, makeObjectStore().objects, makeOcr(), sttIntegration));

      await worker.runOnce();
      assert.equal(cleanupStatus, "pending");
      assert.notEqual(cleanupStatus, "confirmed");
    });
  }
});
