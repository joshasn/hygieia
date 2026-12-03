import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Card, Stat } from "@/components/business/Charts";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { addDaysYMD, parseRange, requireWorkspace } from "@/lib/business";

type Pay = { id: string; amount_minor: number; status: string; method: string | null; provider: string; paid_at: string | null; created_at: string; appointment_id: string;
  appointments: { reference: string; payment_status: string; refund_due_minor: number; service: { name: string } | null } | null };
const RANGES: [string, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
const METHOD: Record<string, string> = { gcash: "GCash", paymaya: "Maya", maya: "Maya", card: "Card", grab_pay: "GrabPay", dob: "Online banking", brankas: "Online banking" };

export default async function Payments({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string; status?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("view_financials")) redirect(`/business/${id}`);              // payments are readable only with the financials permission (RLS too)
  const r = parseRange(sp);
  const [pay, people, refunds] = await Promise.all([
    supabase.from("payments").select("id, amount_minor, status, method, provider, paid_at, created_at, appointment_id, appointments!inner(business_id, reference, payment_status, refund_due_minor, service:services(name))")
      .eq("appointments.business_id", id).gte("created_at", r.fromISO).lt("created_at", r.toISO).order("created_at", { ascending: false }).limit(500),
    supabase.rpc("get_appointment_customers", { p_business: id }),
    supabase.from("appointments").select("id, reference, refund_due_minor, payment_status, starts_at").eq("business_id", id).eq("payment_status", "refund_pending").order("starts_at", { ascending: false }).limit(50),
  ]);
  const who = new Map(((people.data ?? []) as { appointment_id: string; full_name: string | null }[]).map((p) => [p.appointment_id, p.full_name]));
  const all = (pay.data ?? []) as unknown as Pay[];
  const rows = sp.status ? all.filter((p) => p.status === sp.status) : all;
  const sum = (s: string) => all.filter((p) => p.status === s).reduce((a, p) => a + p.amount_minor, 0);
  const owed = ((refunds.data ?? []) as { refund_due_minor: number }[]).reduce((a, x) => a + x.refund_due_minor, 0);
  const href = (o: Record<string, string>) => `/business/${id}/payments?${new URLSearchParams({ range: r.key, ...(r.key === "custom" ? { from: r.from, to: addDaysYMD(r.to, -1) } : {}), ...(sp.status ? { status: sp.status } : {}), ...o })}`;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">Payments & transactions</h1>
          <p className="text-sm text-stone">Only payments confirmed by the payment provider count as received. Pending and failed payments are never added to your totals.</p></div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range">{RANGES.map(([k, l]) => <Link key={k} href={href({ range: k })} className={`px-3 py-1.5 text-sm ${r.key === k ? "bg-ink text-ivory" : "border border-line bg-paper hover:border-ink"}`}>{l}</Link>)}</div>
      </div>
      <dl className="grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
        <Stat label="Received (verified)" value={formatPHP(sum("paid"))} hint="Provider-confirmed in this range" />
        <Stat label="Awaiting payment" value={formatPHP(sum("pending"))} hint="Not counted as received" />
        <Stat label="Refunded" value={formatPHP(sum("refunded"))} />
        <Stat label="Refunds still owed" value={formatPHP(owed)} hint="Across all dates" />
      </dl>
      <div className="flex flex-wrap gap-1.5 text-sm" role="group" aria-label="Payment status">
        {[["", "All"], ["paid", "Paid"], ["pending", "Pending"], ["failed", "Failed"], ["refunded", "Refunded"]].map(([k, l]) => <Link key={k} href={href({ status: k })} className={`px-3 py-1 ${(sp.status ?? "") === k ? "bg-sand font-medium" : "border border-line"}`}>{l}</Link>)}
      </div>
      <Card className="!p-0">
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-line bg-ivory text-xs uppercase tracking-wider text-stone"><tr><th className="p-3">Date</th><th className="p-3">Customer</th><th className="p-3">Service / ref</th><th className="p-3">Method</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-stone">No transactions in this range.</td></tr>}
            {rows.map((p) => (
              <tr key={p.id}><td className="p-3 whitespace-nowrap">{formatDateTimeManila(p.paid_at ?? p.created_at)}</td><td className="p-3">{who.get(p.appointment_id) ?? "Customer"}</td>
                <td className="p-3"><Link className="hover:underline" href={`/business/${id}/bookings?appt=${p.appointment_id}`}>{p.appointments?.service?.name ?? "Booking"}</Link><span className="block text-xs text-stone">{p.appointments?.reference}</span></td>
                <td className="p-3">{p.method ? METHOD[p.method] ?? p.method : "—"}</td><td className="p-3 font-medium">{formatPHP(p.amount_minor)}</td><td className="p-3"><Badge status={p.status} /></td></tr>))}
          </tbody></table></div>
      </Card>
      <p className="text-xs text-stone">Settlement and payout details are not available yet: HYGIEIA records provider-confirmed payments but doesn&apos;t receive payout reports from the provider.</p>
    </div>
  );
}
