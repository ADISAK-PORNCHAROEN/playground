export const CHAT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

const fileTypes = {
  ".pdf": { mime: "application/pdf", signature: "%PDF-" },
  ".png": { mime: "image/png", signature: "png" },
  ".jpg": { mime: "image/jpeg", signature: "jpeg" },
  ".jpeg": { mime: "image/jpeg", signature: "jpeg" },
} as const;

export type ChatMediaType = (typeof fileTypes)[keyof typeof fileTypes]["mime"];

export type ChatUploadFailure = "empty" | "too-large" | "unsupported-type";

export function chatUploadMediaType(filename: string): ChatMediaType | null {
  const name = filename.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  const extension = "." + (name.split(".").pop() ?? "");
  return fileTypes[extension as keyof typeof fileTypes]?.mime ?? null;
}

export async function validateChatUpload(file: File): Promise<ChatUploadFailure | null> {
  if (file.size === 0) return "empty";
  if (file.size > CHAT_UPLOAD_MAX_BYTES) return "too-large";

  const mediaType = chatUploadMediaType(file.name);
  if (!mediaType || (file.type && file.type !== mediaType)) return "unsupported-type";

  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const signature = Object.values(fileTypes).find((definition) => definition.mime === mediaType)?.signature;
  const matchesSignature = signature === "png"
    ? header.length === 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 && header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a
    : signature === "jpeg"
      ? header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
      : new TextDecoder().decode(header).startsWith(signature ?? "");

  return matchesSignature ? null : "unsupported-type";
}

export function safeChatFilename(filename: string): string {
  return (filename.split(/[\\/]/).pop() ?? "attachment")
    .replace(/[\r\n\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 180) || "attachment";
}
