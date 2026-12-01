"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { cancelAppointment, markAppointment, reassignAppointment, rescheduleAppointment } from "../../actions";

type Staff = { id: string; display_name: string };
/** Appointment detail with the change actions. The database re-validates every one (permissions, availability, double booking). */
export function Panel({ businessId, id, startsLocal, staffId, staff, canManage, canMark, canCancel, status, closeHref }: {
  businessId: string; id: string; startsLocal: string; staffId: string | null; staff: Staff[]; canManage: boolean; canMark: boolean; canCancel: boolean; status: string; closeHref: string;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const [when, setWhen] = useState(startsLocal);
  const [who, setWho] = useState(staffId ?? "");
  const live = status === "confirmed";
  const run = (ok: string, f: () => Promise<{ error?: string }>) => start(async () => { const r = await f(); setMsg(r.error ? { error: r.error } : { ok }); });
  const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
  const field = "h-9 border border-line bg-paper px-2 text-sm";
  if (!live) return <p className="mt-4 text-sm text-stone">This booking is {status.replace(/_/g, " ")} and can no longer be changed.</p>;
  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      {canManage && (
        <div className="space-y-2">
          <p className="eyebrow">Reschedule / reassign</p>
          <div className="flex flex-wrap gap-2">
            {/* Manila local time: the value is sent with an explicit +08:00 offset. */}
            <input type="datetime-local" className={field} value={when} step={900} onChange={(e) => setWhen(e.target.value)} />
            <select className={field} value={who} onChange={(e) => setWho(e.target.value)}>{staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={pending} onClick={() => run("Rescheduled.", () => rescheduleAppointment(businessId, id, new Date(`${when}:00+08:00`).toISOString(), who || null))}>Move to this time</button>
            {who && who !== staffId && <button className={btn} disabled={pending} onClick={() => run("Reassigned.", () => reassignAppointment(businessId, id, who))}>Reassign only</button>}
          </div>
        </div>)}
      <div className="flex flex-wrap gap-2">
        {(canManage || canMark) && <><button className={btn} disabled={pending} onClick={() => run("Marked completed.", () => markAppointment(businessId, id, "completed"))}>Mark completed</button>
          <button className={btn} disabled={pending} onClick={() => run("Marked no-show.", () => markAppointment(businessId, id, "no_show"))}>No-show</button></>}
        {(canManage || canCancel) && <button className={`${btn} text-danger`} disabled={pending} onClick={() => {
          const reason = window.prompt("Cancel this booking? The customer will be notified. Reason (optional):");
          if (reason !== null) run("Cancelled.", () => cancelAppointment(businessId, id, reason));
        }}>Cancel booking</button>}
        <Link href={closeHref} className={`${btn} inline-flex items-center`}>Close</Link>
      </div>
      {msg?.error && <p role="alert" className="text-sm text-danger">{msg.error}</p>}
      {msg?.ok && <p className="text-sm text-sage">{msg.ok}</p>}
    </div>
  );
}
