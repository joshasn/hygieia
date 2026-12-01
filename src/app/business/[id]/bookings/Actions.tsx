"use client";

import { useState, useTransition } from "react";
import { cancelAppointment, markAppointment } from "../../actions";

/** Only offers actions the database will accept for a confirmed booking; the database still enforces permissions. */
export function BookingActions({ businessId, id, canManage, canMark }: { businessId: string; id: string; canManage: boolean; canMark: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const run = (f: () => Promise<{ error?: string }>) => start(async () => { setError((await f()).error); });
  const btn = "h-8 border border-line px-3 text-xs hover:border-ink disabled:opacity-50";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {(canManage || canMark) && <>
        <button className={btn} disabled={pending} onClick={() => run(() => markAppointment(businessId, id, "completed"))}>Mark completed</button>
        <button className={btn} disabled={pending} onClick={() => run(() => markAppointment(businessId, id, "no_show"))}>No-show</button></>}
      {canManage && <button className={`${btn} text-danger`} disabled={pending} onClick={() => {
        const reason = window.prompt("Cancel this booking? The customer will be notified. Reason (optional):");
        if (reason !== null) run(() => cancelAppointment(businessId, id, reason));
      }}>Cancel booking</button>}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}
