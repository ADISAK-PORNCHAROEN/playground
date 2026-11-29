import assert from "node:assert/strict";
import test from "node:test";
import { MAX_STT_UPLOAD_BYTES, validateSttUpload } from "../../src/server/jobs/upload-policy";

function mp4Header(): Uint8Array {
  const bytes = new Uint8Array(12);
  bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  return bytes;
}

test("STT upload policy permits a bounded MP4 video with an ISO BMFF signature", () => {
  assert.equal(MAX_STT_UPLOAD_BYTES, 64 * 1024 * 1024);
  assert.deepEqual(
    validateSttUpload({ filename: "video.mp4", declaredContentType: "video/mp4", bytes: mp4Header() }),
    { kind: "valid", contentType: "video/mp4" },
  );
});

test("STT upload policy rejects fake MP4 files and unsupported extensions", () => {
  assert.deepEqual(
    validateSttUpload({ filename: "video.mp4", declaredContentType: "video/mp4", bytes: new Uint8Array(12) }),
    { kind: "rejected", reason: "invalid-mp4" },
  );
  assert.deepEqual(
    validateSttUpload({ filename: "video.mov", declaredContentType: "video/quicktime", bytes: mp4Header() }),
    { kind: "rejected", reason: "unsupported-file-type" },
  );
});
