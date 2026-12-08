import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { UnifaiShell } from "@/components/unifai/Shell";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };
export const dynamic = "force-dynamic";
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export default async function MyOrders() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login?next=/unifai/orders");
  const [o, q] = await Promise.all([
    sb.from("orders").select("id, status, total_minor, pickup_at, created_at, business:businesses(name), items:order_items(name, quantity)").eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50),
    sb.from("quote_requests").select("id, status, details, quoted_minor, created_at, business:businesses(name)").eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50),
  ]);
  const orders = (o.data ?? []) as unknown as { id: string; status: string; total_minor: number; pickup_at: string | null; created_at: string; business: { name: string } | null; items: { name: string; quantity: number }[] }[];
  const quotes = (q.data ?? []) as unknown as { id: string; status: string; details: string; quoted_minor: number | null; created_at: string; business: { name: string } | null }[];
  return (
    <UnifaiShell>
      <h1 className="font-serif text-3xl">My orders</h1>
      <h2 className="mt-8 text-sm font-medium">Pickup orders</h2>
      {orders.length === 0 ? <p className="mt-2 text-sm text-muted">No orders yet. <Link href="/unifai" className="underline">Browse businesses</Link></p> : (
        <ul className="mt-3 space-y-3">{orders.map((r) => (
          <li key={r.id} className="rounded-xl border border-edge bg-card p-4 text-sm">
            <p className="flex justify-between gap-3"><span className="font-medium">{r.business?.name}</span><span>{formatPHP(r.total_minor)}</span></p>
            <p className="text-muted">{r.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
            <p className="mt-1 text-xs text-muted">{label(r.status)} · placed {formatDateTimeManila(r.created_at)}{r.pickup_at ? ` · pickup ${formatDateTimeManila(r.pickup_at)}` : ""}</p>
            <Link href={`/unifai/receipt/order/${r.id}`} className="mt-2 inline-block text-xs underline underline-offset-4 hover:text-charcoal">View receipt<span className="sr-only"> for order at {r.business?.name}</span></Link>
          </li>))}</ul>)}
      <h2 className="mt-8 text-sm font-medium">Quote requests</h2>
      {quotes.length === 0 ? <p className="mt-2 text-sm text-muted">No quote requests yet.</p> : (
        <ul className="mt-3 space-y-3">{quotes.map((r) => (
          <li key={r.id} className="rounded-xl border border-edge bg-card p-4 text-sm">
            <p className="flex justify-between gap-3"><span className="font-medium">{r.business?.name}</span><span>{r.quoted_minor != null ? `Quoted ${formatPHP(r.quoted_minor)}` : label(r.status)}</span></p>
            <p className="mt-1 line-clamp-2 text-muted">{r.details}</p>
            <p className="mt-1 text-xs text-muted">{label(r.status)} · sent {formatDateTimeManila(r.created_at)}</p>
            <Link href={`/unifai/receipt/quote/${r.id}`} className="mt-2 inline-block text-xs underline underline-offset-4 hover:text-charcoal">View receipt<span className="sr-only"> for quote request to {r.business?.name}</span></Link>
          </li>))}</ul>)}
    </UnifaiShell>
  );
}
