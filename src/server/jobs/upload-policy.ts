export const MAX_STT_UPLOAD_BYTES = 64 * 1024 * 1024;
export const MAX_JOB_REQUEST_BYTES = MAX_STT_UPLOAD_BYTES + 1024 * 1024;

const supportedSttFilename = /\.(wav|mp3|m4a|mp4|mpeg|mpga|webm|ogg|flac)$/i;
const mp4FileExtension = /\.mp4$/i;

export type SttUploadValidation =
  | { kind: "valid"; contentType: string }
  | { kind: "rejected"; reason: "unsupported-file-type" | "invalid-mp4" };

export function validateSttUpload(input: {
  filename: string;
  declaredContentType: string;
  bytes: Uint8Array;
}): SttUploadValidation {
  if (!supportedSttFilename.test(input.filename)) {
    return { kind: "rejected", reason: "unsupported-file-type" };
  }

  if (mp4FileExtension.test(input.filename)) {
    const hasIsoBmffHeader =
      input.bytes.byteLength >= 12 &&
      input.bytes[4] === 0x66 &&
      input.bytes[5] === 0x74 &&
      input.bytes[6] === 0x79 &&
      input.bytes[7] === 0x70;

    if (!hasIsoBmffHeader) {
      return { kind: "rejected", reason: "invalid-mp4" };
    }

    return { kind: "valid", contentType: "video/mp4" };
  }

  return {
    kind: "valid",
    contentType: input.declaredContentType || "application/octet-stream",
  };
}
