import type { Pool } from "pg";
import type { AttemptId, AttemptState, ClaimedAttempt, JobService, Lease, ObjectKey, OwnerId, UpstreamId, WorkId, WorkerId } from "./domain";

export type EnqueueWorkInput = {
  workId: WorkId;
  attemptId: AttemptId;
  ownerId: OwnerId;
  service: JobService;
  displayName: string;
  originalObjectKey: ObjectKey;
  sourceSha256: string;
  sourceSize: number;
  contentType: string;
};

export type BeginUploadInput = Omit<EnqueueWorkInput, "attemptId"> & {
  allowDuplicate?: boolean;
};

export type UploadStage = {
  workId: WorkId;
  ownerId: OwnerId;
  originalObjectKey: ObjectKey;
  lease: Lease;
};

export type OwnedAttempt = {
  attemptId: AttemptId;
  attemptNo: number;
  state: AttemptState;
  upstreamId: UpstreamId | null;
  expiresAt: Date | null;
  retryCount: number;
  failureCode: string | null;
  result: unknown | null;
  updatedAt: Date;
};

export type OwnedWork = {
  workId: WorkId;
  service: JobService;
  displayName: string;
  status: AttemptState;
  sourceSize: number;
  contentType: string;
  createdAt: Date;
  updatedAt: Date;
  latestAttempt: OwnedAttempt | null;
  result: unknown | null;
  retryable: boolean;
};

export type OwnedWorkCursor = {
  createdAt: string;
  workId: WorkId;
};

export type OwnedWorkPage = {
  items: OwnedWork[];
  nextCursor: string | null;
};

export type BeginUploadResult =
  | { kind: "started"; stage: UploadStage }
  | { kind: "duplicate"; work: OwnedWork }
  | { kind: "upload-in-progress" };

export type CleanupStatus = "not-requested" | "pending" | "confirmed" | "unsupported" | "unknown" | "failed";
export type StorageCleanupStatus = "not-requested" | "pending" | "unconfirmed" | "confirmed";

export type DeleteReceipt = {
  status: "deleting" | "deleted";
  storageCleanupStatus: StorageCleanupStatus;
  upstreamCleanupStatus: CleanupStatus;
};

export type ClaimedDeletionAttempt = {
  attemptId: AttemptId;
  service: JobService;
  state: AttemptState;
  upstreamId: UpstreamId | null;
  upstreamCleanupStatus: CleanupStatus;
  upstreamCleanupAttempts: number;
  resultObjectKeys: ObjectKey[];
};

export type ClaimedDeletion = {
  workId: WorkId;
  originalObjectKey: ObjectKey | null;
  attempts: ClaimedDeletionAttempt[];
  lease: Lease;
};

export type UpstreamCleanupStatus = Exclude<CleanupStatus, "not-requested">;

export interface JobRepository {
  beginUpload(input: BeginUploadInput, leaseMs?: number): Promise<BeginUploadResult>;
  publishOriginalObject(stage: UploadStage, write: () => Promise<void>): Promise<boolean>;
  completeUpload(stage: UploadStage, attemptId: AttemptId): Promise<boolean>;
  abandonUpload(stage: UploadStage): Promise<boolean>;
  enqueueWork(input: EnqueueWorkInput): Promise<void>;
  retryWork(input: { workId: WorkId; attemptId: AttemptId; ownerId: OwnerId }): Promise<boolean>;
  getOwnedWork(input: { workId: WorkId; ownerId: OwnerId }): Promise<OwnedWork | null>;
  listOwnedWorks(input: {
    ownerId: OwnerId;
    service: JobService;
    query?: string;
    status?: AttemptState;
    limit?: number;
    cursor?: OwnedWorkCursor;
  }): Promise<OwnedWorkPage>;
  requestDelete(input: { workId: WorkId; ownerId: OwnerId }): Promise<DeleteReceipt | null>;
  claimNext(workerId: WorkerId, leaseMs: number): Promise<ClaimedAttempt | null>;
  markSubmissionStarted(claim: ClaimedAttempt): Promise<boolean>;
  attachUpstreamJob(claim: ClaimedAttempt, upstreamId: UpstreamId, expiresAt?: Date): Promise<boolean>;
  markSubmissionRejected(claim: ClaimedAttempt, failureCode: string): Promise<boolean>;
  markSubmissionUnknown(claim: ClaimedAttempt): Promise<boolean>;
  recordPreflightFailure(claim: ClaimedAttempt, failureCode: string, maxRetries: number, retryAfterMs: number): Promise<boolean>;
  markAttemptFailed(claim: ClaimedAttempt, failureCode: string): Promise<boolean>;
  markCapturing(claim: ClaimedAttempt): Promise<boolean>;
  scheduleNextPoll(claim: ClaimedAttempt, delayMs: number): Promise<boolean>;
  recordTransientFailure(claim: ClaimedAttempt, failureCode: string, maxRetries: number, retryAfterMs: number): Promise<boolean>;
  registerResultObject(claim: ClaimedAttempt, key: ObjectKey): Promise<boolean>;
  publishResultObject(claim: ClaimedAttempt, key: ObjectKey, write: () => Promise<void>): Promise<boolean>;
  completeAttempt(claim: ClaimedAttempt, state: "completed" | "partially-completed", result: unknown): Promise<boolean>;
  renewAttemptLease(claim: ClaimedAttempt, leaseMs: number): Promise<boolean>;
  claimDeletion(workerId: WorkerId, leaseMs: number): Promise<ClaimedDeletion | null>;
  renewDeletionLease(claim: ClaimedDeletion, leaseMs: number): Promise<boolean>;
  markUpstreamCleanup(claim: ClaimedDeletion, attemptId: AttemptId, status: UpstreamCleanupStatus, errorCode?: string): Promise<boolean>;
  finishDeletionSweep(claim: ClaimedDeletion, outcome: { storageConfirmed: boolean; retryAfterMs: number; errorCode?: string }): Promise<boolean>;
}

export type RepositoryOptions = {
  schema?: string;
};

export type CreateJobRepository = (pool: Pool, options?: RepositoryOptions) => JobRepository;
