import assert from "node:assert/strict";
import test from "node:test";
import { filterWorkbenchHistory, type WorkbenchHistoryItem } from "../../src/features/workbench/model";

const history: WorkbenchHistoryItem[] = [
  { id: "ocr-1", service: "ocr", title: "Invoice January.pdf", upstreamId: "job-1", status: "failed", result: null, prompt: null, createdAt: "2026-12-01T00:00:00.000Z" },
  { id: "ocr-2", service: "ocr", title: "Invoice February.pdf", upstreamId: "job-2", status: "completed", result: "Paid", prompt: null, createdAt: "2026-12-02T00:00:00.000Z" },
  { id: "chat-1", service: "chat", title: "Invoice question", upstreamId: null, status: "active", result: null, prompt: null, createdAt: "2026-12-03T00:00:00.000Z" },
];

test("history search matches names without case or surrounding-space sensitivity", () => {
  assert.deepEqual(
    filterWorkbenchHistory(history, { query: "  INVOICE feb  ", status: "all" }).map((item) => item.id),
    ["ocr-2"],
  );
});

test("history status filter can select failed items and leaves other statuses out", () => {
  assert.deepEqual(
    filterWorkbenchHistory(history, { query: "invoice", status: "failed" }).map((item) => item.id),
    ["ocr-1"],
  );
});

test("history search and status filter combine and return no unrelated service rows", () => {
  assert.deepEqual(
    filterWorkbenchHistory(history, { query: "invoice", status: "active" }).map((item) => item.id),
    ["chat-1"],
  );
  assert.deepEqual(filterWorkbenchHistory(history, { query: "missing", status: "all" }), []);
});
