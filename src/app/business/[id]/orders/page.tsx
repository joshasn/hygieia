import { redirect } from "next/navigation";
import { Badge } from "@/components/business/Charts";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";
import { OrderActions } from "./Client";

type Order = { id: string; status: string; total_minor: number; pickup_at: string | null; note: string | null; created_at: string; customer_id: string; items: { name: string; quantity: number; unit_price_minor: number }[] };

export default async function Orders({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws } = await requireWorkspace(id);
  if (ws.role === "staff") redirect(`/business/${id}`);
  const [o, c] = await Promise.all([
    supabase.from("orders").select("id, status, total_minor, pickup_at, note, created_at, customer_id, items:order_items(name, quantity, unit_price_minor)").eq("business_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.rpc("business_customer_contacts", { p_business: id }),
  ]);
  const who = new Map(((c.data ?? []) as { customer_id: string; full_name: string | null; phone: string | null }[]).map((p) => [p.customer_id, p]));
  const orders = (o.data ?? []) as unknown as Order[];
  const open = orders.filter((r) => ["placed", "accepted", "preparing", "ready"].includes(r.status));
  const done = orders.filter((r) => !open.includes(r));
  const Row = ({ r }: { r: Order }) => (
    <li className="border border-line bg-paper p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{who.get(r.customer_id)?.full_name ?? "Customer"}{who.get(r.customer_id)?.phone ? ` · ${who.get(r.customer_id)?.phone}` : ""}</span><Badge status={r.status} /></div>
      <ul className="mt-2 text-stone">{r.items.map((i, n) => <li key={n}>{i.quantity} × {i.name} <span className="text-xs">({formatPHP(i.unit_price_minor)})</span></li>)}</ul>
      <p className="mt-2 flex justify-between"><span className="text-xs text-stone">Placed {formatDateTimeManila(r.created_at)}{r.pickup_at ? ` · pickup ${formatDateTimeManila(r.pickup_at)}` : ""}</span><span className="font-medium">{formatPHP(r.total_minor)}</span></p>
      {r.note && <p className="mt-1 text-xs text-stone">Note: {r.note}</p>}
      <OrderActions businessId={id} orderId={r.id} status={r.status} />
    </li>
  );
  return (
    <div>
      <p className="eyebrow">Orders</p>
      <h1 className="display text-3xl mt-2">Pickup orders</h1>
      <p className="mt-1 text-sm text-stone">Customers pay at pickup. Accepting an order doesn&apos;t charge anyone; cancelling returns stock.</p>
      <h2 className="mt-8 font-medium">Open ({open.length})</h2>
      <ul className="mt-3 space-y-3">{open.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No open orders.</li>}{open.map((r) => <Row key={r.id} r={r} />)}</ul>
      <h2 className="mt-8 font-medium">Completed & cancelled ({done.length})</h2>
      <ul className="mt-3 space-y-3">{done.map((r) => <Row key={r.id} r={r} />)}</ul>
    </div>
  );
}
