"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const schema = z.object({ attemptId: z.string().uuid(), pages: z.array(z.object({ pageNumber: z.number().int().positive(), status: z.string(), originalText: z.string(), hasImage: z.boolean(), edit: z.object({ text: z.string(), revision: z.number().int().positive() }).nullable() })) });
type Review = z.infer<typeof schema>;

export function OcrReview({ id, locale }: { id: string; locale: string }) {
  const thai = locale === "th";
  const [review, setReview] = useState<Review | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch(`/api/jobs/${id}/ocr`, { cache: "no-store" });
    if (!response.ok) throw new Error("load");
    const value = schema.parse(await response.json());
    setReview(value);
    setDrafts(Object.fromEntries(value.pages.map(page => [page.pageNumber, page.edit?.text ?? page.originalText])));
  }, [id]);
  useEffect(() => { let cancelled = false; queueMicrotask(() => { if (!cancelled) void load().catch(() => setMessage(thai ? "ไม่สามารถโหลดผล OCR ได้" : "Could not load OCR results.")); }); return () => { cancelled = true; }; }, [load, thai]);
  async function save(page: Review["pages"][number]) {
    if (!review) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/jobs/${id}/ocr`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attemptId: review.attemptId, pageNumber: page.pageNumber, revision: page.edit?.revision ?? 0, text: drafts[page.pageNumber] ?? "" }) });
      if (response.status === 409) { setMessage(thai ? "ข้อมูลถูกแก้ไขในหน้าต่างอื่น กรุณาโหลดใหม่ก่อนบันทึก" : "This page changed in another tab. Reload before saving."); return; }
      if (!response.ok) throw new Error("save");
      await load(); setMessage(thai ? "บันทึกแล้ว" : "Saved.");
    } catch { setMessage(thai ? "ไม่สามารถบันทึกได้" : "Could not save."); }
    finally { setBusy(false); }
  }
  if (!review) return <p role="status">{message || (thai ? "กำลังโหลดผล OCR…" : "Loading OCR results…")}</p>;
  const allText = review.pages.map(page => drafts[page.pageNumber] ?? "").join("\n\n");
  return <section className="ocr-review" aria-label={thai ? "ตรวจผล OCR" : "Review OCR results"}>
    <div className="app-actions">
      <button type="button" onClick={() => void navigator.clipboard.writeText(allText)}>{thai ? "คัดลอกข้อความ" : "Copy text"}</button>
      <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(allText)}`} download="ocr-result.txt">{thai ? "ดาวน์โหลด TXT" : "Download TXT"}</a>
      <button type="button" onClick={() => void load().then(() => setMessage("")).catch(() => setMessage(thai ? "โหลดใหม่ไม่สำเร็จ" : "Could not reload."))}>{thai ? "โหลดใหม่" : "Reload"}</button>
    </div>
    {message && <p role="status">{message}</p>}
    {review.pages.map(page => <article key={page.pageNumber} className="ocr-review-page">
      <h3>{thai ? "หน้า" : "Page"} {page.pageNumber} · {page.status}</h3>
      {page.hasImage && <img src={`/api/jobs/${id}/ocr/${page.pageNumber}`} alt={`${thai ? "เอกสารหน้า" : "Document page"} ${page.pageNumber}`} />}
      {page.status === "completed" ? <>
        <label>{thai ? "ข้อความที่แก้ไข" : "Edited text"}<textarea value={drafts[page.pageNumber] ?? ""} onChange={event => setDrafts(current => ({ ...current, [page.pageNumber]: event.target.value }))} rows={8} /></label>
        <button type="button" disabled={busy} onClick={() => void save(page)}>{thai ? "บันทึกหน้านี้" : "Save page"}</button>
        <details><summary>{thai ? "ข้อความต้นฉบับ" : "Original text"}</summary><pre>{page.originalText}</pre></details>
      </> : <p>{thai ? "หน้านี้ประมวลผลไม่สำเร็จ" : "This page could not be processed."}</p>}
    </article>)}
  </section>;
}
