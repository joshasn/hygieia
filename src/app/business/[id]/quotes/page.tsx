import { redirect } from "next/navigation";
import { Badge } from "@/components/business/Charts";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";
import { QuoteActions } from "./Client";

type Q = { id: string; status: string; details: string; preferred_date: string | null; quoted_minor: number | null; created_at: string; customer_id: string; service: { name: string } | null };

export default async function Quotes({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws } = await requireWorkspace(id);
  if (ws.role === "staff") redirect(`/business/${id}`);
  const [q, c] = await Promise.all([
    supabase.from("quote_requests").select("id, status, details, preferred_date, quoted_minor, created_at, customer_id, service:services(name)").eq("business_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.rpc("business_customer_contacts", { p_business: id }),
  ]);
  const who = new Map(((c.data ?? []) as { customer_id: string; full_name: string | null; phone: string | null; email: string | null }[]).map((p) => [p.customer_id, p]));
  const rows = (q.data ?? []) as unknown as Q[];
  return (
    <div>
      <p className="eyebrow">Requests</p>
      <h1 className="display text-3xl mt-2">Quote requests</h1>
      <p className="mt-1 text-sm text-stone">Reply with a price. Customers see your quote under My orders. Nothing is charged by sending a quote.</p>
      <ul className="mt-6 space-y-3">
        {rows.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No requests yet.</li>}
        {rows.map((r) => { const p = who.get(r.customer_id); return (
          <li key={r.id} className="border border-line bg-paper p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{p?.full_name ?? "Customer"}{p?.phone ? ` · ${p.phone}` : ""}{p?.email ? ` · ${p.email}` : ""}</span><Badge status={r.status} /></div>
            <p className="mt-1 text-xs text-stone">{r.service?.name ?? "General request"} · {formatDateTimeManila(r.created_at)}{r.preferred_date ? ` · wants ${r.preferred_date}` : ""}</p>
            <p className="mt-2 whitespace-pre-wrap">{r.details}</p>
            {r.quoted_minor != null && <p className="mt-2 font-medium">Quoted {formatPHP(r.quoted_minor)}</p>}
            <QuoteActions businessId={id} quoteId={r.id} status={r.status} />
          </li>); })}
      </ul>
    </div>
  );
}
