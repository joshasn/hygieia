"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Minus, Plus, ShoppingBag } from "lucide-react";
import { placeOrder, type ActionState } from "@/app/unifai/b/[slug]/actions";
import { formatPHP } from "@/config/locale";

export type OrderItem = { id: string; kind: "menu" | "product"; name: string; description: string | null; priceMinor: number; meta: string[]; unavailable: boolean };

/** Menu / product list with a pickup cart. Totals shown here are an estimate; the database recomputes the real total when the order is placed. */
export function OrderPanel({ slug, businessId, heading, items, acceptsOrders }: { slug: string; businessId: string; heading: string; items: OrderItem[]; acceptsOrders: boolean }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [pickup, setPickup] = useState(""); const [note, setNote] = useState("");
  const [state, setState] = useState<ActionState>(); const [pending, start] = useTransition();
  const set = (id: string, d: number) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(50, (q[id] ?? 0) + d)) }));
  const chosen = items.filter((i) => (qty[i.id] ?? 0) > 0);
  const total = chosen.reduce((s, i) => s + i.priceMinor * qty[i.id], 0);
  const count = chosen.reduce((s, i) => s + qty[i.id], 0);

  function submit() {
    setState(undefined);
    start(async () => {
      const r = await placeOrder(slug, businessId, chosen.map((i) => ({ kind: i.kind, id: i.id, qty: qty[i.id] })), pickup, note);
      setState(r); if (r?.success) setQty({});
    });
  }
  return (
    <section>
      <h2 className="mt-8 text-sm font-medium">{heading}</h2>
      <ul className="mt-3 divide-y divide-edge rounded-xl border border-edge">
        {items.map((it) => {
          const n = qty[it.id] ?? 0;
          return (
            <li key={it.id} className="flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <p className="text-sm"><span className="font-medium">{it.name}</span> <span className="text-charcoal/80">· {formatPHP(it.priceMinor)}</span></p>
                {it.meta.length > 0 && <p className="text-xs text-muted">{it.meta.join(" · ")}</p>}
                {it.description && <p className="mt-1 text-xs text-charcoal/80">{it.description}</p>}
              </div>
              {acceptsOrders && (it.unavailable ? <span className="shrink-0 text-xs text-muted">Unavailable</span> : (
                <div className="flex shrink-0 items-center gap-2" role="group" aria-label={`Quantity of ${it.name}`}>
                  <button type="button" onClick={() => set(it.id, -1)} disabled={n === 0} aria-label={`Remove one ${it.name}`} className="grid h-8 w-8 place-items-center rounded-lg border border-edge disabled:opacity-40"><Minus size={14} aria-hidden /></button>
                  <span className="w-5 text-center text-sm tabular-nums" aria-live="polite">{n}</span>
                  <button type="button" onClick={() => set(it.id, 1)} aria-label={`Add one ${it.name}`} className="grid h-8 w-8 place-items-center rounded-lg border border-edge hover:border-olive"><Plus size={14} aria-hidden /></button>
                </div>))}
            </li>
          );
        })}
      </ul>

      {acceptsOrders && (
        <div className="mt-5 rounded-xl border border-edge bg-cream/50 p-4">
          <h3 className="flex items-center gap-2 text-sm font-medium"><ShoppingBag size={15} aria-hidden />Pickup order</h3>
          {count === 0 ? <p className="mt-2 text-sm text-muted">Choose items above to start an order.</p> : (
            <div className="mt-3 space-y-3">
              <ul className="space-y-1 text-sm">{chosen.map((i) => <li key={i.id} className="flex justify-between"><span>{qty[i.id]} × {i.name}</span><span>{formatPHP(i.priceMinor * qty[i.id])}</span></li>)}</ul>
              <p className="flex justify-between border-t border-edge pt-2 text-sm font-medium"><span>Estimated total</span><span>{formatPHP(total)}</span></p>
              <label className="block text-sm">Pickup time <span className="text-xs text-muted">(optional, Manila time)</span>
                <input type="datetime-local" value={pickup} onChange={(e) => setPickup(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-edge bg-card px-3 text-sm focus:border-olive focus:outline-none focus:ring-2 focus:ring-olive/25" />
              </label>
              <label className="block text-sm">Note <span className="text-xs text-muted">(optional)</span>
                <textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="mt-1 min-h-16 w-full rounded-xl border border-edge bg-card px-3 py-2 text-sm focus:border-olive focus:outline-none focus:ring-2 focus:ring-olive/25" />
              </label>
              <button type="button" onClick={submit} disabled={pending} className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-olive px-5 text-sm font-medium text-white hover:bg-olive-dark disabled:opacity-60">{pending ? "Placing order…" : "Place pickup order"}</button>
              <p className="text-xs text-muted">Pay at pickup. You&apos;ll be asked to sign in if you haven&apos;t.</p>
            </div>
          )}
          {state?.error && <p role="alert" className="mt-3 text-sm text-danger">{state.error}</p>}
          {state?.success && <p role="status" className="mt-3 text-sm text-olive-dark">{state.success} {state.receiptHref && <Link href={state.receiptHref} className="underline underline-offset-4">View receipt</Link>}</p>}
        </div>
      )}
    </section>
  );
}
