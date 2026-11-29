import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_UPLOAD_MAX_BYTES, safeChatFilename, validateChatUpload } from "../../src/server/chat-upload-policy";

test("chat upload accepts a supported file with a matching signature", async () => {
  const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "scan.jpg", { type: "image/jpeg" });
  assert.equal(await validateChatUpload(jpeg), null);
});

test("chat upload rejects unsupported types and spoofed file signatures", async () => {
  const unsupported = new File(["text"], "notes.txt", { type: "text/plain" });
  const spoofed = new File(["not a pdf"], "scan.pdf", { type: "application/pdf" });
  assert.equal(await validateChatUpload(unsupported), "unsupported-type");
  assert.equal(await validateChatUpload(spoofed), "unsupported-type");
});

test("chat upload enforces the OCR size limit and rejects empty files", async () => {
  const empty = new File([], "empty.png", { type: "image/png" });
  const oversized = { name: "large.png", type: "image/png", size: CHAT_UPLOAD_MAX_BYTES + 1 } as File;
  assert.equal(await validateChatUpload(empty), "empty");
  assert.equal(await validateChatUpload(oversized), "too-large");
});

test("chat attachment names are reduced to a safe basename", () => {
  assert.equal(safeChatFilename("C:\\temp\\report\n.pdf"), "report .pdf");
});
