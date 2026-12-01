"use client";

import { useState, useTransition } from "react";
import { addBlockedDate, postAnnouncement, removeBlockedDate, saveBookingRules, type RulesInput } from "../../manage";

const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
const Msg = ({ m }: { m?: { ok?: string; error?: string } }) => (m?.error ? <p role="alert" className="text-sm text-danger">{m.error}</p> : m?.ok ? <p className="text-sm text-sage">{m.ok}</p> : null);

export type Rules = Omit<RulesInput, "depositInput"> & { deposit_value: number };
export function RulesForm({ businessId, initial }: { businessId: string; initial: Rules }) {
  const [s, setS] = useState(initial);
  const [dep, setDep] = useState(String(initial.deposit_type === "fixed" ? initial.deposit_value / 100 : initial.deposit_value));
  const [pending, start] = useTransition(), [m, setM] = useState<{ ok?: string; error?: string }>();
  const set = <K extends keyof Rules>(k: K, v: Rules[K]) => setS({ ...s, [k]: v });
  const n = (k: keyof Rules, label: string) => <label className="block"><span className="eyebrow mb-1 block">{label}</span><input className={field} inputMode="numeric" value={String(s[k])} onChange={(e) => set(k, Number(e.target.value.replace(/\D/g, "")) as never)} /></label>;
  const sw = (k: keyof Rules, label: string, sub: string) => <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={s[k] as boolean} onChange={(e) => set(k, e.target.checked as never)} /><span>{label}<span className="block text-xs text-stone">{sub}</span></span></label>;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setM(undefined); start(async () => {
      const { deposit_value, ...rest } = s; void deposit_value;
      const r = await saveBookingRules(businessId, { ...rest, depositInput: Number(dep || 0) }); setM(r.error ? { error: r.error } : { ok: "Saved. New rules apply to the next booking." }); }); }}>
      <div className="space-y-3 border border-line bg-paper p-5">
        {sw("instant_booking_enabled", "Accept online bookings", "Customers book and are confirmed automatically. You don't approve each one.")}
        {sw("bookings_paused", "Pause new bookings", "Temporarily stops customers booking. Existing bookings are kept.")}
      </div>
      <div className="grid gap-4 border border-line bg-paper p-5 sm:grid-cols-2">
        <label className="block"><span className="eyebrow mb-1 block">Slot spacing</span><select className={field} value={s.slot_interval_minutes} onChange={(e) => set("slot_interval_minutes", Number(e.target.value))}>{[10, 15, 20, 30, 60].map((x) => <option key={x} value={x}>{x} minutes</option>)}</select></label>
        {n("min_notice_minutes", "Minimum notice (minutes)")}{n("max_advance_days", "Book up to (days ahead)")}
        {n("default_buffer_before_minutes", "Preparation buffer (minutes)")}{n("default_buffer_after_minutes", "Cleanup buffer (minutes)")}{n("hold_minutes", "Payment hold (5–60 minutes)")}
      </div>
      <div className="grid gap-4 border border-line bg-paper p-5 sm:grid-cols-2">
        <label className="block"><span className="eyebrow mb-1 block">Deposit</span><select className={field} value={s.deposit_type} onChange={(e) => set("deposit_type", e.target.value as Rules["deposit_type"])}>
          <option value="none">No deposit</option><option value="fixed">Fixed amount (₱)</option><option value="percentage">Percentage of price</option><option value="full">Full payment</option></select></label>
        {(s.deposit_type === "fixed" || s.deposit_type === "percentage") && <label className="block"><span className="eyebrow mb-1 block">{s.deposit_type === "fixed" ? "Amount (₱)" : "Percent (1–100)"}</span><input className={field} inputMode="decimal" value={dep} onChange={(e) => setDep(e.target.value)} /></label>}
        <p className="text-xs text-stone sm:col-span-2">Deposits are collected online through the payment provider. Nothing is marked paid until the provider confirms it.</p>
      </div>
      <div className="space-y-3 border border-line bg-paper p-5">
        {sw("allow_customer_cancellation", "Customers can cancel online", "")}
        <div className="grid gap-4 sm:grid-cols-3">{n("cancellation_window_hours", "Free cancellation until (hours before)")}
          <label className="block"><span className="eyebrow mb-1 block">Deposit if cancelled in time</span><select className={field} value={s.early_cancel_refund} onChange={(e) => set("early_cancel_refund", e.target.value as "full" | "none")}><option value="full">Refunded</option><option value="none">Not refunded</option></select></label>
          <label className="block"><span className="eyebrow mb-1 block">Deposit if cancelled late</span><select className={field} value={s.late_cancel_refund} onChange={(e) => set("late_cancel_refund", e.target.value as "full" | "none")}><option value="none">Forfeited</option><option value="full">Refunded</option></select></label></div>
        {sw("allow_customer_reschedule", "Customers can reschedule online", "")}{n("reschedule_window_hours", "Reschedule up to (hours before)")}
      </div>
      <Msg m={m} /><button className="h-10 bg-ink px-5 text-sm text-ivory disabled:opacity-60" disabled={pending}>{pending ? "Saving…" : "Save booking rules"}</button>
    </form>);
}

type Block = { id: string; starts_at: string; ends_at: string; reason: string | null; staff_id: string | null };
const fmt = (iso: string) => new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
export function BlockedDates({ businessId, blocks, staff }: { businessId: string; blocks: Block[]; staff: { id: string; display_name: string }[] }) {
  const [start, setStart] = useState(""), [end, setEnd] = useState(""), [reason, setReason] = useState(""), [who, setWho] = useState("");
  const [pending, run] = useTransition(), [m, setM] = useState<{ ok?: string; error?: string }>();
  const name = (id: string | null) => (id ? staff.find((s) => s.id === id)?.display_name ?? "Professional" : "Whole business");
  return (
    <div className="space-y-4">
      <form className="grid gap-3 border border-line bg-paper p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setM(undefined); run(async () => {
        if (!start || !end) return setM({ error: "Choose a start and an end." });
        const r = await addBlockedDate(businessId, new Date(`${start}:00+08:00`).toISOString(), new Date(`${end}:00+08:00`).toISOString(), reason, who || null);   // Manila local time
        setM(r.error ? { error: r.error } : { ok: "Blocked. Customers can't book these times." }); if (!r.error) { setStart(""); setEnd(""); setReason(""); } }); }}>
        <label className="block"><span className="eyebrow mb-1 block">From (Manila time)</span><input type="datetime-local" className={field} value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label className="block"><span className="eyebrow mb-1 block">Until (Manila time)</span><input type="datetime-local" className={field} value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
        <label className="block"><span className="eyebrow mb-1 block">Applies to</span><select className={field} value={who} onChange={(e) => setWho(e.target.value)}><option value="">Whole business</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</select></label>
        <label className="block"><span className="eyebrow mb-1 block">Reason (optional)</span><input className={field} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Holiday" /></label>
        <div className="sm:col-span-2"><Msg m={m} /><button className={`${btn} mt-2 bg-ink text-ivory`} disabled={pending}>Block these times</button></div>
      </form>
      <ul className="divide-y divide-line border border-line bg-paper">
        {blocks.length === 0 && <li className="p-5 text-sm text-stone">No upcoming blocked dates.</li>}
        {blocks.map((b) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><span>{fmt(b.starts_at)} → {fmt(b.ends_at)}<span className="block text-xs text-stone">{name(b.staff_id)}{b.reason ? ` · ${b.reason}` : ""}</span></span>
          <button className={btn} disabled={pending} onClick={() => run(async () => { const r = await removeBlockedDate(businessId, b.id); setM(r.error ? { error: r.error } : undefined); })}>Remove</button></li>)}
      </ul>
    </div>);
}

export function Announce({ businessId }: { businessId: string }) {
  const [t, setT] = useState(""), [b, setB] = useState(""), [pending, start] = useTransition(), [m, setM] = useState<{ ok?: string; error?: string }>();
  return (
    <form className="space-y-3 border border-line bg-paper p-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await postAnnouncement(businessId, t, b); setM(r.error ? { error: r.error } : { ok: `Sent to ${r.sent ?? 0} team member(s).` }); if (!r.error) { setT(""); setB(""); } }); }}>
      <input className={field} placeholder="Title" value={t} onChange={(e) => setT(e.target.value)} required />
      <textarea className="min-h-20 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink" placeholder="Message to your team" value={b} onChange={(e) => setB(e.target.value)} required />
      <Msg m={m} /><button className={`${btn} bg-ink text-ivory`} disabled={pending}>Send announcement</button>
    </form>);
}
