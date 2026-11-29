export type Brand<Value, Name extends string> = Value & { readonly __brand: Name };

export type WorkId = Brand<string, "WorkId">;
export type AttemptId = Brand<string, "AttemptId">;
export type OwnerId = Brand<string, "OwnerId">;
export type UpstreamId = Brand<string, "UpstreamId">;
export type ObjectKey = Brand<string, "ObjectKey">;
export type WorkerId = Brand<string, "WorkerId">;

export type JobService = "ocr" | "stt";
export type AttemptState =
  | "queued"
  | "submitting"
  | "submission-unknown"
  | "running"
  | "capturing"
  | "completed"
  | "partially-completed"
  | "failed";

export type Lease = {
  workerId: WorkerId;
  generation: bigint;
  expiresAt: Date;
};

type ClaimedAttemptBase = {
  workId: WorkId;
  attemptId: AttemptId;
  attemptNo: number;
  service: JobService;
  retryCount: number;
  displayName: string;
  originalObjectKey: ObjectKey;
  sourceSha256: string;
  contentType: string;
  sourceSize: number;
  lease: Lease;
};

export type ClaimedAttempt =
  | (ClaimedAttemptBase & { state: "queued" })
  | (ClaimedAttemptBase & { state: "running"; upstreamId: UpstreamId; upstreamExpiresAt: Date | null })
  | (ClaimedAttemptBase & { state: "capturing"; upstreamId: UpstreamId; upstreamExpiresAt: Date | null });

export type OcrJobStatus = "queued" | "processing" | "completed" | "partially_completed" | "failed";
export type OcrPageStatus = "pending" | "processing" | "completed" | "failed";

export type OcrPage = {
  page_number: number;
  status: OcrPageStatus;
  has_text?: boolean | null;
  original_text?: string | null;
  lines?: Array<{
    text: string;
    confidence: number;
    box: { x1: number; y1: number; x2: number; y2: number };
  }> | null;
  image_size?: { width: number; height: number } | null;
  error?: { code: string; message: string } | null;
  ocr_duration_ms: number | null;
  image_url: string;
};

export type OcrCapture = {
  status: "completed" | "partially_completed";
  pages: OcrPage[];
};

export type ProviderFailure = {
  code: "rejected" | "unavailable" | "invalid-response" | "source-missing" | "source-too-large" | "provider-failed";
  retryable: boolean;
};

export function objectKeyForOcrPage(workId: WorkId, attemptId: AttemptId, pageNumber: number): ObjectKey {
  if (!Number.isInteger(pageNumber) || pageNumber < 1) throw new Error("OCR page numbers must be positive integers");
  return `works/${workId}/attempts/${attemptId}/ocr/pages/${pageNumber}/image` as ObjectKey;
}
