"use client";
import { useState, useTransition } from "react";
import { setOrderStatus } from "@/app/business/actions-orders";

const NEXT: Record<string, [string, string][]> = {
  placed: [["accepted", "Accept"], ["cancelled", "Decline"]],
  accepted: [["preparing", "Start preparing"], ["ready", "Mark ready"], ["cancelled", "Cancel"]],
  preparing: [["ready", "Mark ready"], ["cancelled", "Cancel"]],
  ready: [["completed", "Mark picked up"], ["cancelled", "Cancel"]],
};

export function OrderActions({ businessId, orderId, status }: { businessId: string; orderId: string; status: string }) {
  const [err, setErr] = useState<string>(); const [pending, start] = useTransition();
  const actions = NEXT[status] ?? [];
  if (actions.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {actions.map(([s, label]) => (
        <button key={s} disabled={pending} onClick={() => { if (s === "cancelled" && !confirm("Cancel this order? Stock will be returned.")) return; setErr(undefined); start(async () => setErr((await setOrderStatus(businessId, orderId, s))?.error)); }}
          className={`h-9 border px-3 text-sm disabled:opacity-50 ${s === "cancelled" ? "border-line text-stone hover:border-danger hover:text-danger" : "border-ink bg-ink text-ivory hover:bg-clay-dark"}`}>{label}</button>
      ))}
      {err && <span role="alert" className="text-sm text-danger">{err}</span>}
    </div>
  );
}
