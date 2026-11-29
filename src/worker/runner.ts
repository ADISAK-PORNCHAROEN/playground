import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { ObjectStore } from "../server/storage/minio";
import type { ClaimedAttempt, ObjectKey, UpstreamId, WorkerId } from "../server/jobs/domain";
import { objectKeyForOcrPage } from "../server/jobs/domain";
import type { JobRepository } from "../server/jobs/repository-types";
import type { OcrIntegration, SttIntegration, UploadPayload } from "../server/integrations/jobs";
import { UpstreamHttpError, UpstreamProtocolError } from "../server/integrations/http";

type WorkerRepository = Pick<JobRepository,
  | "claimNext"
  | "markSubmissionStarted"
  | "attachUpstreamJob"
  | "markSubmissionRejected"
  | "markSubmissionUnknown"
  | "markAttemptFailed"
  | "recordPreflightFailure"
  | "markCapturing"
  | "scheduleNextPoll"
  | "recordTransientFailure"
  | "registerResultObject"
  | "publishResultObject"
  | "completeAttempt"
  | "renewAttemptLease"
  | "claimDeletion"
  | "renewDeletionLease"
  | "markUpstreamCleanup"
  | "finishDeletionSweep"
>;

type WorkerOptions = {
  repository: WorkerRepository;
  objects: ObjectStore;
  ocr: OcrIntegration;
  stt: SttIntegration;
  workerId?: WorkerId;
  leaseMs?: number;
  cleanupLeaseMs?: number;
  maxUploadBytes?: number;
  maxRetries?: number;
  pollIntervalMs?: number;
  idleIntervalMs?: number;
};

type LeaseRuntime = {
  signal: AbortSignal;
  lost(): boolean;
  stop(): void;
};

class SourceFailure extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "SourceFailure";
  }
}

function retryDelay(retryCount: number): number {
  return Math.min(60_000, 1_000 * 2 ** Math.min(retryCount, 6));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function startLeaseRuntime(
  parentSignal: AbortSignal,
  leaseMs: number,
  renew: () => Promise<boolean>,
): LeaseRuntime {
  const controller = new AbortController();
  let stopped = false;
  let leaseLost = false;
  let timer: NodeJS.Timeout | undefined;
  const intervalMs = Math.max(1_000, Math.floor(leaseMs / 3));

  const tick = async () => {
    if (stopped || parentSignal.aborted) return;
    try {
      if (!(await renew())) {
        leaseLost = true;
        controller.abort();
        return;
      }
    } catch {
      leaseLost = true;
      controller.abort();
      return;
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };

  timer = setTimeout(tick, intervalMs);
  return {
    signal: AbortSignal.any([parentSignal, controller.signal]),
    lost: () => leaseLost,
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}

async function readOriginal(
  objects: ObjectStore,
  claim: ClaimedAttempt,
  maxBytes: number,
  signal: AbortSignal,
): Promise<UploadPayload> {
  if (claim.sourceSize > maxBytes) throw new SourceFailure("source-too-large");
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(claim.contentType)) throw new SourceFailure("source-integrity-check-failed");
  const object = await objects.get(claim.originalObjectKey, { signal });
  if (!object) throw new SourceFailure("source-missing");
  if (object.size !== null && object.size !== claim.sourceSize) throw new SourceFailure("source-integrity-check-failed");
  if (object.contentType.toLowerCase() !== claim.contentType.toLowerCase()) throw new SourceFailure("source-integrity-check-failed");

  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of object.body) {
    total += chunk.byteLength;
    if (total > maxBytes || total > claim.sourceSize) throw new SourceFailure("source-integrity-check-failed");
    chunks.push(chunk);
  }
  if (total !== claim.sourceSize) throw new SourceFailure("source-integrity-check-failed");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== claim.sourceSha256) throw new SourceFailure("source-integrity-check-failed");

  return { bytes, filename: claim.displayName, contentType: claim.contentType };
}

async function drainStoredObject(body: AsyncIterable<Uint8Array>, maximumBytes: number): Promise<void> {
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maximumBytes) throw new UpstreamProtocolError();
  }
}

export function createWorker(options: WorkerOptions) {
  const workerId = options.workerId ?? randomUUID() as WorkerId;
  const leaseMs = options.leaseMs ?? 90_000;
  const cleanupLeaseMs = options.cleanupLeaseMs ?? 120_000;
  const maxUploadBytes = options.maxUploadBytes ?? 25 * 1024 * 1024;
  const maxRetries = options.maxRetries ?? 8;
  const pollIntervalMs = options.pollIntervalMs ?? 5_000;
  const idleIntervalMs = options.idleIntervalMs ?? 1_000;

  async function processQueued(claim: ClaimedAttempt, runtime: LeaseRuntime): Promise<void> {
    let upload: UploadPayload;
    try {
      if (claim.service === "ocr") {
        const capabilities = await options.ocr.capabilities(runtime.signal);
        if (claim.sourceSize > capabilities.maxUploadBytes || !capabilities.supportedMediaTypes.includes(claim.contentType)) {
          await options.repository.markAttemptFailed(claim, claim.sourceSize > capabilities.maxUploadBytes ? "source-too-large" : "unsupported-media-type");
          return;
        }
        upload = await readOriginal(options.objects, claim, Math.min(maxUploadBytes, capabilities.maxUploadBytes), runtime.signal);
      } else {
        upload = await readOriginal(options.objects, claim, maxUploadBytes, runtime.signal);
      }
    } catch (error) {
      if (runtime.lost()) return;
      if (runtime.signal.aborted) return;
      if (error instanceof SourceFailure) {
        const safeToRetry = error.code === "source-unavailable-before-submit";
        if (safeToRetry) await options.repository.recordPreflightFailure(claim, error.code, maxRetries, retryDelay(claim.retryCount));
        else await options.repository.markAttemptFailed(claim, error.code);
        return;
      }
      await options.repository.recordPreflightFailure(claim, "provider-unavailable-before-submit", maxRetries, retryDelay(claim.retryCount));
      return;
    }

    if (!(await options.repository.markSubmissionStarted(claim))) return;
    try {
      let upstreamId: UpstreamId;
      let expiresAt: Date | undefined;
      if (claim.service === "ocr") {
        const accepted = await options.ocr.submit(upload, runtime.signal);
        upstreamId = accepted.upstreamId;
        expiresAt = accepted.expiresAt;
      } else {
        upstreamId = await options.stt.submit(upload, runtime.signal);
      }
      await options.repository.attachUpstreamJob(claim, upstreamId, expiresAt);
    } catch (error) {
      if (runtime.lost()) return;
      if (error instanceof UpstreamHttpError && error.status >= 400 && error.status < 500 && !isRetryableStatus(error.status)) {
        await options.repository.markSubmissionRejected(claim, "provider-rejected");
      } else {
        await options.repository.markSubmissionUnknown(claim);
      }
    }
  }

  async function processRunning(claim: ClaimedAttempt, runtime: LeaseRuntime): Promise<void> {
    if (claim.state !== "running") return;
    try {
      if (claim.service === "ocr") {
        const snapshot = await options.ocr.status(claim.upstreamId, runtime.signal);
        if (snapshot.status === "failed") {
          await options.repository.markAttemptFailed(claim, "provider-failed");
        } else if (snapshot.status === "completed" || snapshot.status === "partially_completed") {
          await options.repository.markCapturing(claim);
        } else if (snapshot.expiresAt.valueOf() <= Date.now()) {
          await options.repository.markAttemptFailed(claim, "upstream-expired");
        } else {
          await options.repository.scheduleNextPoll(claim, pollIntervalMs);
        }
      } else {
        const snapshot = await options.stt.status(claim.upstreamId, runtime.signal);
        if (snapshot.status === "failed") {
          await options.repository.markAttemptFailed(claim, "provider-failed");
        } else if (snapshot.status === "succeeded") {
          await options.repository.markCapturing(claim);
        } else {
          await options.repository.scheduleNextPoll(claim, pollIntervalMs);
        }
      }
    } catch (error) {
      if (runtime.lost()) return;
      if (runtime.signal.aborted) {
        await options.repository.scheduleNextPoll(claim, 0);
      } else if (error instanceof UpstreamHttpError && error.status === 404) {
        await options.repository.markAttemptFailed(claim, "upstream-expired");
      } else {
        await options.repository.recordTransientFailure(claim, "provider-status-unavailable", maxRetries, retryDelay(claim.retryCount));
      }
    }
  }

  async function storeOcrImage(claim: Extract<ClaimedAttempt, { state: "capturing" }>, pageNumber: number, key: ObjectKey, signal: AbortSignal): Promise<boolean> {
    if (!(await options.repository.registerResultObject(claim, key))) return false;
    const existing = await options.objects.get(key, { signal });
    if (existing) {
      await drainStoredObject(existing.body, 32 * 1024 * 1024);
      return true;
    }
    const image = await options.ocr.pageImage(claim.upstreamId, pageNumber, signal);
    return options.repository.publishResultObject(claim, key, () => options.objects.put(key, image.bytes, image.contentType, { signal }));
  }

  async function processCapture(claim: ClaimedAttempt, runtime: LeaseRuntime): Promise<void> {
    if (claim.state !== "capturing") return;
    try {
      if (claim.service === "stt") {
        const result = await options.stt.result(claim.upstreamId, runtime.signal);
        await options.repository.completeAttempt(claim, "completed", result);
        return;
      }

      const capture = await options.ocr.pages(claim.upstreamId, runtime.signal);
      if (capture.pages.length === 0) throw new UpstreamProtocolError();
      const pages: unknown[] = [];
      let partiallyCompleted = capture.status === "partially_completed";
      for (const page of capture.pages) {
        if (runtime.signal.aborted || runtime.lost()) return;
        const hasImage = page.status === "completed";
        let imageObjectKey: ObjectKey | null = null;
        if (hasImage) {
          imageObjectKey = objectKeyForOcrPage(claim.workId, claim.attemptId, page.page_number);
          if (!(await storeOcrImage(claim, page.page_number, imageObjectKey, runtime.signal))) return;
        } else {
          partiallyCompleted = true;
        }
        const storedPage: Record<string, unknown> = { ...page };
        delete storedPage.image_url;
        pages.push({ ...storedPage, imageObjectKey });
      }
      await options.repository.completeAttempt(claim, partiallyCompleted ? "partially-completed" : "completed", { pages });
    } catch (error) {
      if (runtime.lost()) return;
      if (runtime.signal.aborted) {
        await options.repository.scheduleNextPoll(claim, 0);
      } else if (error instanceof UpstreamHttpError && error.status === 404) {
        await options.repository.markAttemptFailed(claim, "upstream-expired");
      } else {
        await options.repository.recordTransientFailure(claim, "capture-unavailable", maxRetries, retryDelay(claim.retryCount));
      }
    }
  }

  async function processDeletion(claim: NonNullable<Awaited<ReturnType<JobRepository["claimDeletion"]>>>, runtime: LeaseRuntime): Promise<void> {
    let errorCode: string | undefined;
    for (const attempt of claim.attempts) {
      if (runtime.lost() || runtime.signal.aborted) return;
      if (attempt.upstreamCleanupStatus !== "pending") continue;
      if (!attempt.upstreamId) {
        await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "unknown", "missing-upstream-id");
        continue;
      }
      if (attempt.service === "stt" && !options.stt.delete) {
        await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "unsupported");
        continue;
      }
      try {
        if (attempt.service === "ocr") await options.ocr.delete(attempt.upstreamId, runtime.signal);
        else await options.stt.delete!(attempt.upstreamId, runtime.signal);
        await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "confirmed");
      } catch (error) {
        if (runtime.lost()) return;
        if (error instanceof UpstreamHttpError && error.status === 404) {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "unknown", "upstream-job-not-found");
        } else if (error instanceof UpstreamHttpError && error.status === 405 && attempt.service === "stt") {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "unsupported", "upstream-delete-unsupported");
        } else if (error instanceof UpstreamHttpError && error.status === 409 && attempt.service === "stt") {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "pending", "upstream-job-active");
          errorCode = "upstream-job-active";
        } else if (error instanceof UpstreamHttpError && !isRetryableStatus(error.status)) {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "failed", "upstream-delete-rejected");
        } else if (attempt.upstreamCleanupAttempts + 1 >= maxRetries) {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "failed", "upstream-delete-unavailable");
        } else {
          await options.repository.markUpstreamCleanup(claim, attempt.attemptId, "pending", "upstream-delete-unavailable");
          errorCode = "upstream-delete-unavailable";
        }
      }
    }

    if (runtime.lost() || runtime.signal.aborted) return;
    const keys = new Set<ObjectKey>();
    if (claim.originalObjectKey) keys.add(claim.originalObjectKey);
    for (const attempt of claim.attempts) for (const key of attempt.resultObjectKeys) keys.add(key);
    let storageConfirmed = true;
    for (const key of keys) {
      if (runtime.lost() || runtime.signal.aborted) return;
      try {
        const outcome = await options.objects.delete(key);
        if (!outcome.physicallyDeleted) {
          storageConfirmed = false;
          errorCode = "storage-delete-unconfirmed";
        }
      } catch {
        storageConfirmed = false;
        errorCode = "storage-delete-failed";
      }
    }
    if (runtime.lost() || runtime.signal.aborted) return;
    await options.repository.finishDeletionSweep(claim, {
      storageConfirmed,
      retryAfterMs: errorCode ? 30_000 : 1_000,
      errorCode,
    });
  }

  const runOnce = async (signal: AbortSignal = new AbortController().signal): Promise<"idle" | "processed"> => {
      if (signal.aborted) return "idle";
      const deletion = await options.repository.claimDeletion(workerId, cleanupLeaseMs);
      if (deletion) {
        const runtime = startLeaseRuntime(signal, cleanupLeaseMs, () => options.repository.renewDeletionLease(deletion, cleanupLeaseMs));
        try { await processDeletion(deletion, runtime); } finally { runtime.stop(); }
        return "processed";
      }
      const attempt = await options.repository.claimNext(workerId, leaseMs);
      if (!attempt) return "idle";
      const runtime = startLeaseRuntime(signal, leaseMs, () => options.repository.renewAttemptLease(attempt, leaseMs));
      try {
        if (attempt.state === "queued") await processQueued(attempt, runtime);
        else if (attempt.state === "running") await processRunning(attempt, runtime);
        else await processCapture(attempt, runtime);
      } finally {
        runtime.stop();
      }
      return "processed";
  };

  return {
    workerId,
    runOnce,
    async run(signal: AbortSignal): Promise<void> {
      while (!signal.aborted) {
        try {
          const result = await runOnce(signal);
          if (result === "idle" && !signal.aborted) await delay(idleIntervalMs, undefined, { signal });
        } catch (error) {
          if (signal.aborted) break;
          const name = error instanceof Error ? error.name : "UnknownError";
          process.stderr.write(`worker tick failed: ${name}\n`);
          try { await delay(idleIntervalMs, undefined, { signal }); } catch { break; }
        }
      }
    },
  };
}
