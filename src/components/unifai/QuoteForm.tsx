"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { requestQuote, type ActionState } from "@/app/unifai/b/[slug]/actions";

export function QuoteForm({ slug, businessId, services }: { slug: string; businessId: string; services: { id: string; name: string; quote: boolean }[] }) {
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [state, action, pending] = useActionState<ActionState, FormData>(requestQuote.bind(null, slug, businessId, serviceId), undefined);
  const field = "mt-1 w-full rounded-xl border border-edge bg-card px-3 text-sm focus:border-olive focus:outline-none focus:ring-2 focus:ring-olive/25";
  return (
    <form action={action} className="mt-5 space-y-3 rounded-xl border border-edge bg-cream/50 p-4">
      <h3 className="text-sm font-medium">Request a quote or appointment</h3>
      <label className="block text-sm">Service
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={`${field} h-11`}>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.quote ? " (quote)" : ""}</option>)}
          <option value="">Something else</option>
        </select>
      </label>
      <label className="block text-sm">What do you need?
        <textarea name="details" required minLength={10} maxLength={1500} className={`${field} min-h-24 py-2`} placeholder="Describe the job, size, location and anything we should know." />
      </label>
      <label className="block text-sm">Preferred date <span className="text-xs text-muted">(optional)</span>
        <input type="date" name="date" className={`${field} h-11`} />
      </label>
      <button disabled={pending} className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-olive px-5 text-sm font-medium text-white hover:bg-olive-dark disabled:opacity-60">{pending ? "Sending…" : "Send request"}</button>
      <p className="text-xs text-muted">You&apos;ll be asked to sign in if you haven&apos;t. The business replies with a quote; nothing is charged.</p>
      {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      {state?.success && <p role="status" className="text-sm text-olive-dark">{state.success} {state.receiptHref && <Link href={state.receiptHref} className="underline underline-offset-4">View receipt</Link>}</p>}
    </form>
  );
}