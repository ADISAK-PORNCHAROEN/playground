"use client";
import { useEffect, useRef, useState } from "react";
import { srt, type Segment } from "./stt-transcript";

type Review = { segments: Segment[]; texts: string[]; revision: number };
export function SttReview({ id, thai, video }: { id: string; thai: boolean; video: boolean }) {
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const media = useRef<HTMLMediaElement>(null);
  const currentId = useRef(id);
  const loadGeneration = useRef(0);
  const labels = thai ? { title: "ตรวจสอบข้อความ", original: "ต้นฉบับ", edited: "ฉบับแก้ไข", save: "บันทึก", reload: "โหลดใหม่", noTime: "ไม่มีเวลาในผลลัพธ์ จึงไม่สามารถเลื่อนเสียงหรือส่งออก SRT ได้", failed: "ไม่สามารถโหลดหรือบันทึกได้", conflict: "ข้อมูลถูกแก้ไขจากหน้าต่างอื่น กรุณาโหลดใหม่", video: "วิดีโอต้นฉบับ", audio: "เสียงต้นฉบับ" } : { title: "Review transcript", original: "Original", edited: "Edited", save: "Save edits", reload: "Reload", noTime: "Timestamps are unavailable; seeking and SRT export are disabled.", failed: "Could not load or save transcript.", conflict: "Another tab changed this transcript. Reload before saving.", video: "Original video", audio: "Original audio" };
  async function load(signal?: AbortSignal) {
    const generation = ++loadGeneration.current;
    setLoading(true);
    try { const response = await fetch(`/api/jobs/${id}/transcript`, { signal }); if (!response.ok) throw new Error(); const data = await response.json(); if (currentId.current === id && loadGeneration.current === generation && !signal?.aborted) { setReview(data); setError(""); } } catch { if (currentId.current === id && loadGeneration.current === generation && !signal?.aborted) setError(labels.failed); } finally { if (currentId.current === id && loadGeneration.current === generation && !signal?.aborted) setLoading(false); }
  }
  useEffect(() => { currentId.current = id; const controller = new AbortController(); queueMicrotask(() => { if (!controller.signal.aborted) void load(controller.signal); }); return () => { controller.abort(); loadGeneration.current++; }; }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    if (!review || loading || saving) return; setSaving(true);
    const generation = loadGeneration.current;
    const isCurrent = () => currentId.current === id && loadGeneration.current === generation;
    try { const response = await fetch(`/api/jobs/${id}/transcript`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: review.revision, texts: review.texts }) }); if (!isCurrent()) return; if (response.status === 409) { setError(labels.conflict); return; } if (!response.ok) throw new Error(); const data = await response.json(); if (isCurrent()) { setReview((current) => isCurrent() && current ? { ...current, revision: data.revision } : current); setError(""); } } catch { if (isCurrent()) setError(labels.failed); } finally { setSaving(false); }
  }
  function download(content: string, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!review) return error ? <p role="alert">{error}</p> : null;
  const original = review.segments.map((segment) => segment.text);
  const originalSrt = srt(review.segments, original); const editedSrt = srt(review.segments, review.texts);
  return <section aria-label={labels.title}>
    <h3>{labels.title}</h3>
    {video
      ? <video className="stt-review-media" ref={(element) => { media.current = element; }} controls playsInline preload="metadata" aria-label={labels.video} src={`/api/jobs/${id}/audio`} />
      : <audio className="stt-review-media" ref={(element) => { media.current = element; }} controls preload="metadata" aria-label={labels.audio} src={`/api/jobs/${id}/audio`} />}
    {!originalSrt && <p>{labels.noTime}</p>}
    {review.segments.map((segment, index) => <div key={index}>
      {segment.start !== null && segment.end !== null && <button type="button" onClick={() => { if (media.current) { media.current.currentTime = segment.start ?? 0; void media.current.play(); } }}>{segment.start.toFixed(2)}s</button>}
      <p>{labels.original}: {segment.text}</p>
      <textarea aria-label={`${labels.edited} ${index + 1}`} value={review.texts[index]} disabled={loading} maxLength={10000} onChange={(event) => setReview({ ...review, texts: review.texts.map((text, i) => i === index ? event.target.value : text) })} />
    </div>)}
    {error && <p role="alert">{error}</p>}
    <div className="app-actions"><button type="button" disabled={saving || loading} onClick={() => void save()}>{labels.save}</button><button type="button" disabled={saving || loading} onClick={() => void load()}>{labels.reload}</button>
      <button type="button" onClick={() => download(original.join("\n"), "original.txt", "text/plain;charset=utf-8")}>{labels.original} TXT</button>
      <button type="button" onClick={() => download(review.texts.join("\n"), "edited.txt", "text/plain;charset=utf-8")}>{labels.edited} TXT</button>
      {originalSrt && <button type="button" onClick={() => download(originalSrt, "original.srt", "text/plain;charset=utf-8")}>{labels.original} SRT</button>}
      {editedSrt && <button type="button" onClick={() => download(editedSrt, "edited.srt", "text/plain;charset=utf-8")}>{labels.edited} SRT</button>}
    </div>
  </section>;
}
