import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { englishWorkbenchMessages } from "../../src/features/workbench/messages";
import { TaskProgress } from "../../src/features/workbench/task-progress";

const copy = englishWorkbenchMessages.task.progress;

function render(status: "queued" | "running" | "completed" | "partially-completed" | "failed") {
  return renderToStaticMarkup(createElement(TaskProgress, { service: "stt", status, copy }));
}

test("STT progress marks the current stage without inventing a percentage", () => {
  const html = render("running");
  assert.match(html, /The connected service is processing your file\./);
  assert.match(html, /Transcribing audio/);
  assert.equal((html.match(/data-state="complete"/g) ?? []).length, 2);
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1);
  assert.equal((html.match(/data-state="pending"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /\b\d+%\b/);
});

test("completed and partial STT jobs show every pipeline stage as complete", () => {
  for (const status of ["completed", "partially-completed"] as const) {
    const html = render(status);
    assert.equal((html.match(/data-state="complete"/g) ?? []).length, 5);
    assert.doesNotMatch(html, /aria-current="step"/);
  }
});

test("failed jobs explain retry availability without showing a false timeline", () => {
  const html = render("failed");
  assert.match(html, /remains available for a retry/);
  assert.doesNotMatch(html, /task-progress-steps/);
});
