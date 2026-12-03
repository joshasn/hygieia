import { redirect } from "next/navigation";
import { formatPHP } from "@/config/locale";
import { compute, type ApptRow } from "@/lib/analytics-compute";
import { requireWorkspace } from "@/lib/business";

const WEEKS = 8;
function Bars({ title, values, fmt }: { title: string; values: number[]; fmt: (n: number) => string }) {
  const max = Math.max(1, ...values);
  return (
    <section className="border border-line bg-paper p-5">
      <h2 className="font-medium">{title}</h2>
      <div className="mt-4 flex h-36 items-end gap-2" role="img" aria-label={`${title}, last ${WEEKS} weeks: ${values.map(fmt).join(", ")}`}>
        {values.map((v, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[10px] text-stone">{v ? fmt(v) : ""}</span>
            <div className={`w-full ${i === values.length - 1 ? "bg-clay" : "bg-clay/40"}`} style={{ height: `${v ? Math.max(4, (v / max) * 80) : 1}%` }} />
          </div>))}
      </div>
      <div className="mt-1 flex gap-2 text-[10px] text-stone">{values.map((_, i) => <span key={i} className="flex-1 text-center">{i === values.length - 1 ? "This wk" : `-${values.length - 1 - i}w`}</span>)}</div>
    </section>);
}

export default async function Analytics({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, can } = await requireWorkspace(id);
  if (!can("view_operational_analytics") && !can("view_financials")) redirect(`/business/${id}`);
  const money = can("view_financials");
  const since = new Date(new Date().getTime() - 400 * 86400000).toISOString();
  // RLS decides which rows come back; owners and managers see the business, never another business.
  const { data } = await supabase.from("appointments").select("id, status, starts_at, ends_at, created_at, price_minor, paid_minor, customer_user_id, staff_id")
    .eq("business_id", id).gte("starts_at", since).order("starts_at", { ascending: false }).limit(5000);
  const m = compute((data ?? []) as ApptRow[], new Date().getTime(), WEEKS);
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  const tiles: [string, string][] = [["Appointments today", String(m.today)], ["Upcoming", String(m.upcoming)], ["Customers (all time)", String(m.customers)],
    ["Completion rate (90 days)", pct(m.completionRate)], ["Cancellation rate (90 days)", pct(m.cancellationRate)], ...(money ? [["Revenue this month (completed)", formatPHP(m.monthlyRevenue)] as [string, string]] : [])];
  return (
    <div>
      <p className="eyebrow">Analytics</p>
      <h1 className="display text-3xl mt-2">{ws.name}</h1>
      <p className="mt-1 text-sm text-stone">Calculated from your real bookings, in Philippine time. Weeks run Monday to Sunday.</p>
      {!m.hasData && <p className="mt-6 border border-line bg-paper p-6 text-sm text-stone">No bookings yet, so there is nothing to chart. Figures appear as customers book.</p>}
      <dl className="mt-6 grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-3">
        {tiles.map(([k, v]) => <div key={k} className="bg-paper p-5"><dt className="text-xs text-stone">{k}</dt><dd className="display mt-2 text-3xl">{v}</dd></div>)}
      </dl>
      {!money && <p className="mt-2 text-xs text-stone">Revenue is hidden because you don&apos;t have the financials permission.</p>}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Bars title="Bookings per week" values={m.bookings} fmt={String} />
        <Bars title="New customers per week" values={m.newCustomers} fmt={String} />
        {money && <Bars title="Revenue per week (completed)" values={m.revenue} fmt={(n) => formatPHP(n, { compact: true })} />}
      </div>
    </div>
  );
}
