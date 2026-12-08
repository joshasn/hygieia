import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { getReceipt } from "@/lib/unifai/receipts";
import { UnifaiShell } from "@/components/unifai/Shell";
import { PrintButton } from "@/components/unifai/PrintButton";

export const metadata: Metadata = { title: "Receipt", robots: { index: false } };
export const dynamic = "force-dynamic";
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export default async function ReceiptPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (kind !== "order" && kind !== "quote") notFound();
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/unifai/receipt/${kind}/${id}`)}`);
  const r = await getReceipt(kind, id);
  if (!r) notFound();
  const isOrder = r.kind === "order";
  return (
    <UnifaiShell>
      <article aria-labelledby="receipt-title" className="mx-auto max-w-xl rounded-2xl border border-edge bg-card p-6 sm:p-8 print:border-0 print:p-0">
        <p className="text-xs uppercase tracking-[0.18em] text-muted">{isOrder ? "Pickup order receipt" : "Quote request receipt"}</p>
        <h1 id="receipt-title" className="mt-1 font-serif text-3xl">{r.business}</h1>
        {r.city && <p className="text-sm text-muted">{r.city}</p>}
        <dl className="mt-6 grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Reference</dt><dd className="font-mono">{r.reference}</dd>
          <dt className="text-muted">Status</dt><dd>{label(r.status)}</dd>
          <dt className="text-muted">{isOrder ? "Placed" : "Sent"}</dt><dd><time dateTime={r.createdAt}>{formatDateTimeManila(r.createdAt)}</time></dd>
          {r.when && <><dt className="text-muted">{isOrder ? "Pickup time" : "Preferred date"}</dt><dd>{isOrder ? formatDateTimeManila(r.when) : r.when}</dd></>}
          {r.service && <><dt className="text-muted">Service</dt><dd>{r.service}</dd></>}
        </dl>

        {isOrder ? (
          <table className="mt-6 w-full text-sm">
            <caption className="sr-only">Items in this order</caption>
            <thead><tr className="border-b border-edge text-left text-muted"><th scope="col" className="py-2 font-normal">Item</th><th scope="col" className="py-2 text-right font-normal">Qty</th><th scope="col" className="py-2 text-right font-normal">Price</th><th scope="col" className="py-2 text-right font-normal">Amount</th></tr></thead>
            <tbody>{r.lines.map((l, i) => <tr key={i} className="border-b border-edge/60"><th scope="row" className="py-2 text-left font-normal">{l.name}</th><td className="py-2 text-right">{l.qty}</td><td className="py-2 text-right">{formatPHP(l.unitMinor)}</td><td className="py-2 text-right">{formatPHP(l.unitMinor * l.qty)}</td></tr>)}</tbody>
            <tfoot><tr><th scope="row" colSpan={3} className="pt-3 text-right font-medium">Total</th><td className="pt-3 text-right font-medium">{formatPHP(r.totalMinor ?? 0)}</td></tr></tfoot>
          </table>
        ) : (
          <div className="mt-6 text-sm">
            <h2 className="font-medium">Your request</h2>
            <p className="mt-1 whitespace-pre-wrap text-charcoal/90">{r.note}</p>
            <p className="mt-4"><span className="text-muted">Quoted price: </span>{r.totalMinor != null ? formatPHP(r.totalMinor) : "Not quoted yet"}</p>
          </div>
        )}

        {isOrder && r.note && <p className="mt-4 text-sm"><span className="text-muted">Your note: </span>{r.note}</p>}
        <p className="mt-6 rounded-xl bg-olive-soft px-4 py-3 text-sm text-olive-dark">
          {isOrder ? (r.status === "cancelled" ? "This order was cancelled. Nothing is due." : "Payment is due at pickup. This receipt confirms the order was placed; it does not show a payment.") : "Quotes are free. Nothing is due for sending a request."}
        </p>
        <p className="mt-3 text-xs text-muted">This is not a tax invoice. Keep your reference to talk to the business about this {isOrder ? "order" : "request"}.</p>
        <div className="mt-6 flex flex-wrap gap-3 print:hidden"><PrintButton /><Link href="/unifai/orders" className="inline-flex h-11 items-center px-3 text-sm text-muted underline underline-offset-4 hover:text-charcoal">Back to my orders</Link></div>
      </article>
    </UnifaiShell>
  );
}
