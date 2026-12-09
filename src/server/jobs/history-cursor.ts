import type { OwnedWorkCursor } from "./repository-types";

const cursorTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const cursorWorkId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isCursorTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !cursorTimestamp.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 23) === value.slice(0, 23);
}

export function encodeOwnedWorkCursor(cursor: OwnedWorkCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function parseOwnedWorkCursor(value: string): OwnedWorkCursor | null {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(value)) return null;

  let decoded: unknown;
  try {
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) return null;
    decoded = JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }

  if (
    typeof decoded !== "object" ||
    decoded === null ||
    !("createdAt" in decoded) ||
    !("workId" in decoded) ||
    !isCursorTimestamp(decoded.createdAt) ||
    typeof decoded.workId !== "string" ||
    !cursorWorkId.test(decoded.workId)
  ) return null;

  return { createdAt: decoded.createdAt, workId: decoded.workId as OwnedWorkCursor["workId"] };
}
