"use client";

import { useState, useTransition } from "react";
import { removeService, saveService, setServiceActive } from "../../manage";

type Staff = { id: string; display_name: string };
export type Svc = { id: string; name: string; description: string | null; price_minor: number; duration_minutes: number; buffer_before_minutes: number | null; buffer_after_minutes: number | null; is_active: boolean; staffIds: string[] };
const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
const num = (s: string) => (s.trim() === "" ? null : Number(s));

export function ServiceForm({ businessId, svc, staff, onDone }: { businessId: string; svc?: Svc; staff: Staff[]; onDone?: () => void }) {
  const [pending, start] = useTransition();
  const [v, setV] = useState({ name: svc?.name ?? "", description: svc?.description ?? "", price: svc ? String(svc.price_minor / 100) : "", duration: svc ? String(svc.duration_minutes) : "60",
    before: svc?.buffer_before_minutes?.toString() ?? "", after: svc?.buffer_after_minutes?.toString() ?? "", staffIds: svc?.staffIds ?? [] });
  const [err, setErr] = useState<string>(), [ok, setOk] = useState(false);
  const set = (k: keyof typeof v, x: string | string[]) => setV({ ...v, [k]: x });
  return (
    <form className="space-y-3 border border-line bg-paper p-5" onSubmit={(e) => { e.preventDefault(); setErr(undefined); setOk(false); start(async () => {
      const r = await saveService(businessId, svc?.id ?? null, { name: v.name, description: v.description, pricePHP: Number(v.price), duration: Number(v.duration), bufferBefore: num(v.before), bufferAfter: num(v.after), staffIds: v.staffIds });
      if (r.error) setErr(r.error); else { setOk(true); if (!svc) setV({ name: "", description: "", price: "", duration: "60", before: "", after: "", staffIds: [] }); onDone?.(); }
    }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2"><span className="eyebrow mb-1 block">Service name</span><input className={field} value={v.name} onChange={(e) => set("name", e.target.value)} required /></label>
        <label className="block"><span className="eyebrow mb-1 block">Price (₱)</span><input className={field} inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} required /></label>
        <label className="block"><span className="eyebrow mb-1 block">Duration (minutes)</span><input className={field} inputMode="numeric" value={v.duration} onChange={(e) => set("duration", e.target.value)} required /></label>
        <label className="block"><span className="eyebrow mb-1 block">Preparation buffer (min, optional)</span><input className={field} inputMode="numeric" value={v.before} onChange={(e) => set("before", e.target.value)} placeholder="Business default" /></label>
        <label className="block"><span className="eyebrow mb-1 block">Cleanup buffer (min, optional)</span><input className={field} inputMode="numeric" value={v.after} onChange={(e) => set("after", e.target.value)} placeholder="Business default" /></label>
        <label className="block sm:col-span-2"><span className="eyebrow mb-1 block">Description</span><textarea className="min-h-20 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink" value={v.description} onChange={(e) => set("description", e.target.value)} /></label>
      </div>
      {staff.length > 0 && (
        <div><p className="eyebrow mb-2">Who performs it</p><p className="mb-2 text-xs text-stone">Leave all unticked to allow every professional.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">{staff.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.staffIds.includes(s.id)} onChange={(e) => set("staffIds", e.target.checked ? [...v.staffIds, s.id] : v.staffIds.filter((x) => x !== s.id))} />{s.display_name}</label>)}</div></div>)}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}{ok && <p className="text-sm text-sage">Saved. Customers see the change in the marketplace and the app.</p>}
      <button className={`${btn} bg-ink text-ivory`} disabled={pending}>{pending ? "Saving…" : svc ? "Save changes" : "Add service"}</button>
    </form>);
}

export function ServiceRow({ businessId, svc, staff }: { businessId: string; svc: Svc; staff: Staff[] }) {
  const [edit, setEdit] = useState(false), [pending, start] = useTransition(), [note, setNote] = useState<string>();
  const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(svc.price_minor / 100);
  return (
    <li className="border border-line bg-paper p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className={`font-medium ${svc.is_active ? "" : "text-stone line-through"}`}>{svc.name}</p><p className="text-sm text-stone">{peso} · {svc.duration_minutes} min{svc.description ? ` · ${svc.description}` : ""}</p></div>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit"}</button>
          <button className={btn} disabled={pending} onClick={() => start(async () => { const r = await setServiceActive(businessId, svc.id, !svc.is_active); setNote(r.error); })}>{svc.is_active ? "Turn off" : "Turn on"}</button>
          <button className={`${btn} text-danger`} disabled={pending} onClick={() => { if (!window.confirm(`Remove "${svc.name}"? If it has bookings it will be switched off instead, so booking history keeps its name.`)) return;
            start(async () => { const r = await removeService(businessId, svc.id); setNote(r.error ?? (r.archived ? "It has bookings, so it was switched off instead of deleted." : undefined)); }); }}>Remove</button>
        </div>
      </div>
      {note && <p role="alert" className="mt-2 text-sm text-stone">{note}</p>}
      {edit && <div className="mt-4"><ServiceForm businessId={businessId} svc={svc} staff={staff} onDone={() => setEdit(false)} /></div>}
    </li>);
}
