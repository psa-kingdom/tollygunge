"use client";
import { ExportPreview } from "./export-preview";
import { useRef, useState } from "react";
import { membershipDeclarationPdf, type DeclarationRow } from "./membership-declaration-pdf";
import { DocumentPreview } from "./document-preview";
export function SignatureInput({ value, onUpload, rows, error }: { value?: string; onUpload: (file: File) => Promise<void>; rows: DeclarationRow[]; error?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [ink, setInk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [preview,setPreview] = useState<Blob>();
  const [downloadError, setDownloadError] = useState("");
  async function download() {
    setDownloading(true);
    setDownloadError("");
    try {
      const pdf = await membershipDeclarationPdf(rows);
      setPreview(pdf.output("blob"));
    } catch {
      setDownloadError("The form preview could not be created. Try again.");
    } finally {
      setDownloading(false);
    }
  }
  return <section className="signature-field form-span" aria-label="Applicant signature">
    {preview && <ExportPreview file={preview} filename="tpa-membership-declaration.pdf" onClose={() => setPreview(undefined)} />}
    <h3>Applicant signature *</h3>
    <p>Draw with your cursor or finger, then save. Alternatively, download the declaration, sign it and upload it below.</p>
    <canvas ref={canvas} width={800} height={240} aria-label="Draw your signature here; alternatively upload a signed form below" style={{ width: "100%", maxWidth: 600, height: 180, touchAction: "none", background: "white", border: "1px solid #8494a3", borderRadius: 8 }}
      onPointerDown={e => { const c = canvas.current!; const ctx = c.getContext("2d")!; const r = c.getBoundingClientRect(); c.setPointerCapture(e.pointerId); drawing.current = true; ctx.beginPath(); ctx.moveTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height); }}
      onPointerMove={e => { if (!drawing.current) return; const c=canvas.current!; const r=c.getBoundingClientRect(); const ctx=c.getContext("2d")!; ctx.lineWidth=3; ctx.lineCap="round"; ctx.strokeStyle="#172e40"; ctx.lineTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height); ctx.stroke(); setInk(true); }}
      onPointerUp={() => { drawing.current=false; }} onPointerCancel={() => { drawing.current=false; }} />
    <div className="form-actions">
      <button type="button" className="button secondary" disabled={saving} onClick={() => { canvas.current?.getContext("2d")?.clearRect(0,0,800,240); setInk(false); }}>Clear drawing</button>
      <button type="button" className="button" disabled={!ink || saving} onClick={() => { setSaving(true); canvas.current?.toBlob(blob => { if (!blob) { setSaving(false); return; } void onUpload(new File([blob], "signature.png", { type: "image/png" })).finally(() => setSaving(false)); }, "image/png"); }}>{saving ? "Saving…" : "Save signature"}</button>
      <button type="button" className="button secondary" disabled={downloading} onClick={() => void download()}>{downloading ? "Preparing form…" : "Preview form to sign"}</button>
    </div>
    {downloadError && <p className="field-error" role="alert">{downloadError}</p>}
    <label>Upload signature or signed form (PNG, JPEG or PDF, up to 5 MB)<input id="verification-signatureDocument" type="file" accept="image/png,image/jpeg,application/pdf" aria-required="true" aria-invalid={!!error} aria-describedby={error ? "verification-signature-error" : undefined} disabled={saving} onChange={e => { const file=e.target.files?.[0]; if(file) { setSaving(true); void onUpload(file).finally(()=>setSaving(false)); } }} /></label>
    {error && <small className="field-error" id="verification-signature-error">{error}</small>}
    {value ? <DocumentPreview id={value} label="Saved signature or signed form" /> : <p>A saved signature or signed form is required before submission.</p>}
  </section>;
}
