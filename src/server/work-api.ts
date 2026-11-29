import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { AuthenticationRequiredError, requireOwner } from "./auth";
import type { AttemptId, OwnerId, WorkId } from "./jobs/domain";
import { createPostgresJobRepository } from "./jobs/repository";
import type { OwnedWork } from "./jobs/repository-types";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 5000 });
export const jobs = createPostgresJobRepository(pool, {
  schema: process.env.NODE_ENV === "production" ? undefined : process.env.E2E_JOB_SCHEMA,
});

export async function ownerId(): Promise<OwnerId> {
  const owner = await requireOwner();
  return owner.subject as unknown as OwnerId;
}

export function publicWork(work: OwnedWork) {
  let result = work.latestAttempt?.result ?? null;
  if (work.service === "ocr" && result && typeof result === "object" && "pages" in result && Array.isArray(result.pages)) {
    result = {
      ...result,
      pages: result.pages.map((page: unknown) => {
        if (!page || typeof page !== "object") return page;
        return Object.fromEntries(Object.entries(page).filter(([key]) => key !== "imageObjectKey"));
      }),
    };
  }
  return {
    id: work.workId,
    service: work.service,
    title: work.displayName,
    status: work.status,
    result,
    createdAt: work.createdAt.toISOString(),
    updatedAt: work.updatedAt.toISOString(),
  };
}

export function validWorkId(value: string): value is WorkId {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export function apiFailure(error: unknown): Response {
  if (error instanceof AuthenticationRequiredError) return Response.json({ error: "Authentication required." }, { status: 401 });
  return Response.json({ error: "Jobs are temporarily unavailable." }, { status: 503 });
}

export function newAttemptId(): AttemptId {
  return randomUUID() as AttemptId;
}
