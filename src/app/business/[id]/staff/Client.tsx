"use client";

import { useState, useTransition } from "react";
import { inviteStaff, removalPreview, removeStaff, reviewTimeOff, revokeInvitation, setMemberAccess, type PlanItem } from "../../actions";

export const PERMISSION_LABELS: Record<string, string> = {
  view_all_appointments: "See all appointments", manage_appointments: "Manage all bookings", cancel_bookings: "Cancel bookings", manage_staff_schedules: "Manage employee schedules",
  approve_time_off: "Approve time off", view_customer_contact: "See customer contact details", view_operational_analytics: "See operational analytics", view_financials: "See revenue & financials",
  manage_services: "Manage services & prices", manage_portfolio: "Manage portfolio", manage_business_settings: "Manage business settings", manage_staff: "Manage employees & invitations", mark_appointments: "Mark arrived / completed / no-show",
};
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";

function Perms({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {Object.entries(PERMISSION_LABELS).map(([k, l]) => (
        <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} />{l}</label>))}
    </div>);
}

export function InviteForm({ businessId, isOwner }: { businessId: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [phone, setPhone] = useState("");
  const [role, setRole] = useState<"manager" | "staff">("staff"), [prof, setProf] = useState(true), [perms, setPerms] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  if (!open) return <button className={btn} onClick={() => setOpen(true)}>Invite team member</button>;
  return (
    <form className="space-y-3 border border-line bg-paper p-5" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await inviteStaff(businessId, { name, email, phone, role, permissions: perms, professional: prof });
      if (r.error) setMsg({ error: r.error }); else { setMsg({ ok: "Invitation sent. They accept it from the HYGIEIA app or by signing in with this email." }); setName(""); setEmail(""); setPhone(""); setPerms([]); }
    }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className={field} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className={field} placeholder="Mobile (e.g. 0917 123 4567)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <select className={field} value={role} onChange={(e) => setRole(e.target.value as "manager" | "staff")}><option value="staff">Employee</option>{isOwner && <option value="manager">Manager</option>}</select>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prof} onChange={(e) => setProf(e.target.checked)} />Bookable professional (appears in the customer booking flow)</label>
      <div><p className="eyebrow mb-2">Extra permissions</p><Perms value={perms} onChange={setPerms} /></div>
      {msg?.error && <p role="alert" className="text-sm text-danger">{msg.error}</p>}{msg?.ok && <p className="text-sm text-sage">{msg.ok}</p>}
      <div className="flex gap-2"><button className={`${btn} bg-ink text-ivory`} disabled={pending}>{pending ? "Sending…" : "Send invitation"}</button><button type="button" className={btn} onClick={() => setOpen(false)}>Close</button></div>
    </form>);
}

export function RevokeButton({ businessId, id }: { businessId: string; id: string }) {
  const [p, start] = useTransition();
  return <button className={btn} disabled={p} onClick={() => start(async () => { await revokeInvitation(businessId, id); })}>Revoke</button>;
}

export function TimeOffRow({ businessId, id }: { businessId: string; id: string }) {
  const [p, start] = useTransition();
  const [err, setErr] = useState<string>();
  const go = (approve: boolean) => start(async () => { const note = approve ? "" : window.prompt("Reason for declining (optional):") ?? ""; setErr((await reviewTimeOff(businessId, id, approve, note)).error); });
  return <div className="flex items-center gap-2"><button className={btn} disabled={p} onClick={() => go(true)}>Approve</button><button className={btn} disabled={p} onClick={() => go(false)}>Decline</button>{err && <span role="alert" className="text-xs text-danger">{err}</span>}</div>;
}

type Member = { user_id: string; name: string; role: string; permissions: string[]; staff_id: string | null };
export function AccessEditor({ businessId, m }: { businessId: string; m: Member }) {
  const [open, setOpen] = useState(false), [role, setRole] = useState<"manager" | "staff">(m.role === "manager" ? "manager" : "staff"), [perms, setPerms] = useState(m.permissions);
  const [p, start] = useTransition(); const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  if (!open) return <button className={btn} onClick={() => setOpen(true)}>Edit access</button>;
  return (
    <div className="mt-3 w-full space-y-3 border-t border-line pt-3">
      <select className={`${field} max-w-48`} value={role} onChange={(e) => setRole(e.target.value as "manager" | "staff")}><option value="staff">Employee</option><option value="manager">Manager</option></select>
      <Perms value={perms} onChange={setPerms} />
      {msg?.error && <p role="alert" className="text-sm text-danger">{msg.error}</p>}{msg?.ok && <p className="text-sm text-sage">{msg.ok}</p>}
      <div className="flex gap-2"><button className={`${btn} bg-ink text-ivory`} disabled={p} onClick={() => start(async () => { const r = await setMemberAccess(businessId, m.user_id, role, perms); setMsg(r.error ? { error: r.error } : { ok: "Saved. They've been notified." }); })}>Save access</button>
        <button className={btn} onClick={() => setOpen(false)}>Close</button></div>
    </div>);
}

type Cand = { staff_id: string; name: string };
type Item = { appointment_id: string; reference: string; starts_at: string; status: string; service: string | null; customer: string | null; in_progress: boolean; candidates: Cand[] };
type Preview = { staff: { id: string; name: string }; upcoming: Item[]; counts: { upcoming: number; in_progress: number; reassignable: number; needs_attention: number }; pending_time_off: number; pending_invitations: number };
const fmt = (iso: string) => new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** The staff-removal safeguard: nothing is silently deleted. Every upcoming booking needs an explicit reassign or cancel decision. */
export function RemoveStaff({ businessId, staffId, name, isOwner }: { businessId: string; staffId: string; name: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false), [prev, setPrev] = useState<Preview>(), [err, setErr] = useState<string>(), [pending, start] = useTransition();
  const [choice, setChoice] = useState<Record<string, string>>({}), [reason, setReason] = useState(""), [confirm, setConfirm] = useState(false);
  function load() { setOpen(true); start(async () => { const r = await removalPreview(businessId, staffId); if (r.error) return setErr(r.error);
    const p = r.preview as Preview; setPrev(p); setChoice(Object.fromEntries(p.upcoming.filter((i) => !i.in_progress).map((i) => [i.appointment_id, i.candidates[0]?.staff_id ?? "cancel"]))); }); }
  const plan = (): PlanItem[] => (prev?.upcoming ?? []).filter((i) => !i.in_progress).map((i) => choice[i.appointment_id] === "cancel" || !choice[i.appointment_id] ? { appointment_id: i.appointment_id, action: "cancel" } : { appointment_id: i.appointment_id, action: "reassign", to_staff: choice[i.appointment_id] });
  const go = (mode: "finalize" | "deactivate_keep") => start(async () => { const r = await removeStaff(businessId, staffId, mode, mode === "finalize" ? plan() : [], reason); if (r.error) setErr(r.error); else { setOpen(false); setPrev(undefined); } });
  if (!open) return <button className={`${btn} text-danger`} onClick={load}>Remove…</button>;
  const cancels = plan().filter((x) => x.action === "cancel").length;
  return (
    <div className="mt-3 w-full space-y-3 border-t border-line pt-3">
      <p className="font-medium">Remove {name}</p>
      {!prev && !err && <p className="text-sm text-stone">Checking upcoming appointments…</p>}
      {prev && (<>
        <p className="text-sm text-stone">{prev.counts.upcoming} upcoming appointment(s){prev.counts.in_progress ? `, ${prev.counts.in_progress} in progress` : ""}. Past records are always kept. Nothing is deleted without your decision below.</p>
        {prev.upcoming.length > 0 && (
          <ul className="divide-y divide-line border border-line">
            {prev.upcoming.map((i) => (
              <li key={i.appointment_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>{fmt(i.starts_at)} · {i.service ?? "Service"} · {i.customer ?? "Customer"}</span>
                {i.in_progress ? <span className="text-xs text-stone">In progress, finish it first</span> : (
                  <select className="h-9 border border-line bg-paper px-2 text-sm" value={choice[i.appointment_id]} onChange={(e) => setChoice({ ...choice, [i.appointment_id]: e.target.value })}>
                    {i.candidates.map((c) => <option key={c.staff_id} value={c.staff_id}>Reassign to {c.name}</option>)}<option value="cancel">Cancel this booking (customer notified)</option></select>)}
              </li>))}
          </ul>)}
        <input className={field} placeholder="Reason (shared with affected customers if bookings are cancelled)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {cancels > 0 && <label className="flex items-center gap-2 text-sm text-danger"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I understand {cancels} booking(s) will be cancelled and customers notified.</label>}
        <div className="flex flex-wrap gap-2">
          <button className={`${btn} bg-danger text-ivory`} disabled={pending || prev.counts.in_progress > 0 || (cancels > 0 && !confirm)} onClick={() => go("finalize")}>Remove {name}</button>
          {isOwner && <button className={btn} disabled={pending} onClick={() => go("deactivate_keep")} title="Stops new bookings but keeps their current appointments so you can manage them later">Deactivate and keep appointments</button>}
          <button className={btn} onClick={() => { setOpen(false); setErr(undefined); }}>Cancel</button>
        </div></>)}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </div>);
}
