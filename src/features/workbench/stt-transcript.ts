export type Segment = { text: string; start: number | null; end: number | null };
export function segmentsOf(result: unknown): Segment[] {
  if (!result || typeof result !== "object" || !("segments" in result) || !Array.isArray(result.segments)) return [];
  return result.segments.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("text" in item) || typeof item.text !== "string") return [];
    const value = item as Record<string, unknown>;
    const start = typeof value.start === "number" && Number.isFinite(value.start) && value.start >= 0 ? value.start : null;
    const end = typeof value.end === "number" && Number.isFinite(value.end) && start !== null && value.end > start ? value.end : null;
    return [{ text: item.text, start, end }];
  });
}
export function srt(segments: Segment[], texts: string[]): string | null {
  if (segments.some((s) => s.start === null || s.end === null)) return null;
  const timestamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
  };
  return segments.map((segment, i) => `${i + 1}\n${timestamp(segment.start!)} --> ${timestamp(segment.end!)}\n${texts[i].replace(/\r/g, "")}\n`).join("\n");
}

