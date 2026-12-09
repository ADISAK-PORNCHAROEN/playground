import assert from "node:assert/strict";
import test from "node:test";
import { encodeOwnedWorkCursor, parseOwnedWorkCursor } from "../../src/server/jobs/history-cursor";
import type { WorkId } from "../../src/server/jobs/domain";

test("history cursor keeps microsecond ordering and the work id intact", () => {
  const cursor = {
    createdAt: "2026-12-08T11:12:13.123456Z",
    workId: "6b7ce9af-c3b2-4b3a-a2e5-93b3a2f1c4d8" as WorkId,
  };
  assert.deepEqual(parseOwnedWorkCursor(encodeOwnedWorkCursor(cursor)), cursor);
});

test("history cursor rejects malformed and oversized client values", () => {
  assert.equal(parseOwnedWorkCursor("not-a-cursor"), null);
  assert.equal(parseOwnedWorkCursor(Buffer.from(JSON.stringify({ createdAt: "2026-12-08T11:12:13.123Z", workId: "not-an-id" })).toString("base64url")), null);
  assert.equal(parseOwnedWorkCursor(Buffer.from(JSON.stringify({ createdAt: "2026-02-31T11:12:13.123456Z", workId: "6b7ce9af-c3b2-4b3a-a2e5-93b3a2f1c4d8" })).toString("base64url")), null);
  assert.equal(parseOwnedWorkCursor("A".repeat(257)), null);
});
