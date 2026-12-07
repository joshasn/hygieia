"use client";
import { useId, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { readImage } from "@/lib/onboarding/repository";

/** Image picker with drag-and-drop, preview, loading and error states. Stores a downscaled data URL (prototype). */
export function ImageUpload({ label, value, onChange, shape = "wide", maxEdge = 1200, hint }: { label: string; value: string | null; onChange: (v: string | null) => void; shape?: "wide" | "square" | "thumb"; maxEdge?: number; hint?: string }) {
  const id = useId(); const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [over, setOver] = useState(false);
  const size = shape === "wide" ? "aspect-[3/1] w-full" : shape === "square" ? "aspect-square w-28" : "aspect-square w-24";

  async function take(f: File | undefined) {
    if (!f) return; setErr(null); setBusy(true);
    try { onChange(await readImage(f, maxEdge)); } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed."); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  return (
    <div>
      <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-charcoal"><span id={`${id}-l`}>{label}</span><span className="text-xs font-normal text-muted">Optional</span></span>
      <div className={`relative ${size} overflow-hidden rounded-xl border border-dashed ${over ? "border-olive bg-olive-soft" : "border-edge bg-cream/60"}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <button type="button" onClick={() => input.current?.click()} aria-labelledby={`${id}-l`} className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-xs text-muted hover:text-charcoal">
            {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <ImagePlus size={18} aria-hidden />}
            <span>{busy ? "Processing…" : shape === "thumb" ? "Add" : "Click or drop an image"}</span>
          </button>
        )}
        {value && (
          <button type="button" onClick={() => onChange(null)} aria-label={`Remove ${label}`} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-charcoal/75 text-white hover:bg-charcoal"><X size={14} aria-hidden /></button>
        )}
      </div>
      <input ref={input} id={id} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => void take(e.target.files?.[0])} />
      {err ? <p role="alert" className="mt-1.5 text-xs text-danger">{err}</p> : hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}
