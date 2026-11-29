import type { OcrCapture, OcrJobStatus, OcrPage, UpstreamId } from "../jobs/domain";

export type UploadPayload = {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
};

export type OcrCapabilities = {
  supportedMediaTypes: string[];
  maxUploadBytes: number;
  jobTtlSeconds: number;
};

export type OcrSubmission = {
  upstreamId: UpstreamId;
  status: OcrJobStatus;
  expiresAt: Date;
};

export type OcrSnapshot = {
  status: OcrJobStatus;
  expiresAt: Date;
};

export type OcrPageImage = {
  bytes: Uint8Array;
  contentType: string;
};

export interface OcrIntegration {
  capabilities(signal: AbortSignal): Promise<OcrCapabilities>;
  submit(file: UploadPayload, signal: AbortSignal): Promise<OcrSubmission>;
  status(upstreamId: UpstreamId, signal: AbortSignal): Promise<OcrSnapshot>;
  pages(upstreamId: UpstreamId, signal: AbortSignal): Promise<OcrCapture>;
  pageImage(upstreamId: UpstreamId, pageNumber: number, signal: AbortSignal): Promise<OcrPageImage>;
  delete(upstreamId: UpstreamId, signal: AbortSignal): Promise<void>;
}

export type SttStatus = "queued" | "running" | "succeeded" | "failed";

export type SttSnapshot = {
  status: SttStatus;
};

export interface SttIntegration {
  submit(file: UploadPayload, signal: AbortSignal): Promise<UpstreamId>;
  status(upstreamId: UpstreamId, signal: AbortSignal): Promise<SttSnapshot>;
  result(upstreamId: UpstreamId, signal: AbortSignal): Promise<unknown>;
  delete?(upstreamId: UpstreamId, signal: AbortSignal): Promise<void>;
}

export type OcrPageContract = OcrPage;
