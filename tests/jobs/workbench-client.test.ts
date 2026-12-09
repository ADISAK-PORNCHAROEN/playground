import assert from "node:assert/strict";
import test from "node:test";
import { playgroundWorkbenchClient, WorkbenchClientError } from "../../src/features/workbench/client";

const duplicateWork = {
  id: "24a1cbbf-53f8-4a3c-92e0-0fd2ce0711db",
  service: "ocr",
  title: "invoice.png",
  status: "completed",
  result: { pages: [{ page_number: 1, status: "completed", original_text: "Paid" }] },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:01:00.000Z",
};

function sampleFile() {
  return new File([new Uint8Array([137, 80, 78, 71])], "invoice.png", { type: "image/png" });
}

test("duplicate upload response gives the caller the owned existing work", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "duplicate-upload", duplicate: duplicateWork }), { status: 409 });
  try {
    await assert.rejects(
      playgroundWorkbenchClient.run({ kind: "submit-task", service: "ocr", file: sampleFile() }),
      (error: unknown) => error instanceof WorkbenchClientError &&
        error.failure.kind === "duplicate-upload" &&
        error.failure.work.id === duplicateWork.id,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("creating another job sends the explicit duplicate choice with the original file", async () => {
  const originalFetch = globalThis.fetch;
  const postedForms: FormData[] = [];
  globalThis.fetch = async (_input, init) => {
    postedForms.push(init?.body as FormData);
    return new Response(JSON.stringify({ work: { ...duplicateWork, id: "7008e04c-e429-4113-a845-3a0ea42ed9a1", status: "queued", result: null } }), { status: 202 });
  };
  try {
    const file = sampleFile();
    const result = await playgroundWorkbenchClient.run({ kind: "submit-task", service: "ocr", file, allowDuplicate: true });
    assert.equal(result.kind, "task-work");
    const postedForm = postedForms[0];
    assert.ok(postedForm);
    assert.equal(postedForm.get("allowDuplicate"), "true");
    assert.equal((postedForm.get("file") as File).name, file.name);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an identical upload already in progress is surfaced without creating another attempt", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "duplicate-upload-in-progress" }), { status: 409 });
  try {
    await assert.rejects(
      playgroundWorkbenchClient.run({ kind: "submit-task", service: "ocr", file: sampleFile() }),
      (error: unknown) => error instanceof WorkbenchClientError && error.failure.kind === "upload-in-progress",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("task history sends search, status, cursor and page size to the owner-scoped endpoint", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ items: [{ ...duplicateWork, retryable: true }], nextCursor: "next-page" }));
  };
  try {
    assert.ok(playgroundWorkbenchClient.searchTaskHistory);
    const page = await playgroundWorkbenchClient.searchTaskHistory("ocr", { query: "  INV_100%  ", status: "failed" }, "current-page");
    assert.equal(page.items[0]?.title, "invoice.png");
    assert.equal(page.items[0]?.retryable, true);
    assert.equal(page.nextCursor, "next-page");
    const requested = new URL(requestedUrl, "https://playground.test");
    assert.equal(requested.pathname, "/api/jobs");
    assert.equal(requested.searchParams.get("service"), "ocr");
    assert.equal(requested.searchParams.get("q"), "INV_100%");
    assert.equal(requested.searchParams.get("status"), "failed");
    assert.equal(requested.searchParams.get("cursor"), "current-page");
    assert.equal(requested.searchParams.get("limit"), "50");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
