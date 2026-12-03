import Link from "next/link";
import { BarChart, Badge, Card, Stat } from "@/components/business/Charts";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { addDaysYMD, manilaDay, manilaMonth, manilaParts, manilaYMD, pad, parseRange, requireWorkspace } from "@/lib/business";

type Row = { id: string; starts_at: string; ends_at: string; status: string; price_minor: number | null; paid_minor: number; customer_user_id: string | null; created_at: string; staff_id: string | null;
  service: { name: string } | null; staff: { display_name: string } | null };
const RANGES: [string, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
const LIVE = ["confirmed", "completed", "pending_payment"];

export default async function Overview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, ws, can } = await requireWorkspace(id);
  const staffView = ws.role === "staff", money = can("view_financials");
  const r = parseRange(sp);
  const today = manilaDay(), month = manilaMonth(), now = new Date().toISOString(), in7 = manilaDay(new Date(), 7).to;
  // RLS decides what rows come back: owners/managers see the business, staff see only their own appointments.
  const sel = "id, starts_at, ends_at, status, price_minor, paid_minor, customer_user_id, created_at, staff_id, service:services(name), staff:staff_members(display_name)";
  const [inRange, todayQ, upcomingQ, recentQ, staffQ, timeOffQ, payQ, monthPay, prior] = await Promise.all([
    supabase.from("appointments").select(sel).eq("business_id", id).gte("starts_at", r.fromISO).lt("starts_at", r.toISO).limit(3000),
    supabase.from("appointments").select(sel).eq("business_id", id).gte("starts_at", today.from).lt("starts_at", today.to).order("starts_at"),
    supabase.from("appointments").select(sel).eq("business_id", id).eq("status", "confirmed").gte("starts_at", now).lt("starts_at", in7).order("starts_at").limit(8),
    staffView ? Promise.resolve({ data: [] }) : supabase.from("appointments").select(sel).eq("business_id", id).order("created_at", { ascending: false }).limit(6),
    staffView ? Promise.resolve({ data: null }) : supabase.from("staff_members").select("id, display_name, is_active").eq("business_id", id).is("removed_at", null).order("sort_order"),
    staffView ? Promise.resolve({ count: 0 }) : supabase.from("staff_time_off_requests").select("id", { count: "exact", head: true }).eq("business_id", id).eq("status", "pending"),
    money ? supabase.from("payments").select("amount_minor, paid_at, appointments!inner(business_id)").eq("status", "paid").eq("appointments.business_id", id).gte("paid_at", r.fromISO).lt("paid_at", r.toISO) : Promise.resolve({ data: [] }),
    money ? supabase.from("payments").select("amount_minor, paid_at, appointments!inner(business_id)").eq("status", "paid").eq("appointments.business_id", id).gte("paid_at", month.from).lt("paid_at", month.to) : Promise.resolve({ data: [] }),
    supabase.from("appointments").select("customer_user_id").eq("business_id", id).lt("created_at", r.fromISO).not("customer_user_id", "is", null).limit(5000),
  ]);
  const rows = (inRange.data ?? []) as unknown as Row[], todays = (todayQ.data ?? []) as unknown as Row[], upcoming = (upcomingQ.data ?? []) as unknown as Row[], recent = (recentQ.data ?? []) as unknown as Row[];
  const team = (staffQ.data ?? []) as { id: string; display_name: string; is_active: boolean }[];
  const cnt = (a: Row[], f: (s: string) => boolean) => a.filter((x) => f(x.status)).length;
  const known = new Set(((prior.data ?? []) as { customer_user_id: string }[]).map((x) => x.customer_user_id));
  const newCustomers = new Set(rows.filter((x) => x.customer_user_id && !known.has(x.customer_user_id) && x.status !== "expired").map((x) => x.customer_user_id)).size;
  const sum = (d: unknown) => ((d ?? []) as { amount_minor: number }[]).reduce((a, p) => a + p.amount_minor, 0);
  const todayPaid = ((payQ.data ?? []) as { amount_minor: number; paid_at: string }[]).filter((p) => manilaParts(p.paid_at).ymd === manilaYMD()).reduce((a, p) => a + p.amount_minor, 0);

  // per-day series across the chosen range (Manila days)
  const dayList = Array.from({ length: r.days }, (_, i) => addDaysYMD(r.from, i));
  const bookingsByDay = dayList.map((d) => rows.filter((x) => manilaParts(x.starts_at).ymd === d && x.status !== "expired" && !x.status.startsWith("cancelled")).length);
  const revByDay = dayList.map((d) => ((payQ.data ?? []) as { amount_minor: number; paid_at: string }[]).filter((p) => manilaParts(p.paid_at).ymd === d).reduce((a, p) => a + p.amount_minor, 0));
  const labels = dayList.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`);
  const busy = new Set(todays.filter((x) => x.status === "confirmed").map((x) => x.staff_id));
  const alerts = [
    ...(cnt(todays, (s) => s === "pending_payment") ? [`${cnt(todays, (s) => s === "pending_payment")} booking(s) today are waiting for payment.`] : []),
    ...((timeOffQ.count ?? 0) > 0 ? [`${timeOffQ.count} time-off request(s) need your review.`] : []),
    ...(todays.some((x) => x.status === "confirmed" && !x.staff_id) ? ["A booking today has no professional assigned."] : []),
  ];
  const rangeHref = (k: string) => `/business/${id}?range=${k}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{staffView ? "My dashboard" : `Welcome back`}</h1>
          <p className="text-sm text-stone">{ws.name} · {formatDateTimeManila(new Date(), { timeStyle: undefined, dateStyle: "full" })}</p></div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range">
          {RANGES.map(([k, l]) => <Link key={k} href={rangeHref(k)} className={`px-3 py-1.5 text-sm ${r.key === k ? "bg-ink text-ivory" : "border border-line bg-paper hover:border-ink"}`}>{l}</Link>)}
          <form className="flex items-center gap-1.5" action={`/business/${id}`}>
            <input type="hidden" name="range" value="custom" />
            <input type="date" name="from" defaultValue={r.key === "custom" ? r.from : ""} required className="h-9 border border-line bg-paper px-2 text-sm" aria-label="From date" />
            <input type="date" name="to" defaultValue={r.key === "custom" ? addDaysYMD(r.to, -1) : ""} required className="h-9 border border-line bg-paper px-2 text-sm" aria-label="To date" />
            <button className={`h-9 px-3 text-sm ${r.key === "custom" ? "bg-ink text-ivory" : "border border-line bg-paper hover:border-ink"}`}>Apply</button></form>
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="border border-amber-300 bg-amber-50 p-4 text-sm" role="status"><p className="font-medium">Needs your attention</p><ul className="mt-1 list-inside list-disc text-amber-900">{alerts.map((a) => <li key={a}>{a}</li>)}</ul></div>)}

      <dl className="grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
        <Stat label="Today's bookings" value={String(cnt(todays, (s) => LIVE.includes(s)))} />
        <Stat label="Upcoming (next 7 days)" value={String(upcoming.length)} hint={upcoming.length === 8 ? "Showing the next 8" : undefined} />
        <Stat label="Completed" value={String(cnt(rows, (s) => s === "completed"))} hint="In the selected range" />
        <Stat label="Cancelled" value={String(cnt(rows, (s) => s.startsWith("cancelled")))} hint="In the selected range" />
        {money && <Stat label="Payments received today" value={formatPHP(todayPaid)} hint="Verified by the payment provider" />}
        {money && <Stat label="Payments received this month" value={formatPHP(sum(monthPay.data))} hint="Verified by the payment provider" />}
        {!staffView && <Stat label="New customers" value={String(newCustomers)} hint="First booking in the selected range" />}
        {!staffView && <Stat label="Active employees" value={String(team.filter((s) => s.is_active).length)} />}
      </dl>
      {!money && !staffView && <p className="-mt-3 text-xs text-stone">Revenue is hidden because you don&apos;t have the financials permission.</p>}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Bookings" className={money ? "" : "xl:col-span-2"}><BarChart title="Bookings per day" labels={labels} values={bookingsByDay} format={String} /></Card>
        {money && <Card title="Payments received"><BarChart title="Payments received per day" labels={labels} values={revByDay} format={(n) => formatPHP(n)} /></Card>}
        {!staffView && (
          <Card title="Employees today">
            <ul className="divide-y divide-line text-sm">
              {team.length === 0 && <li className="py-2 text-stone">No employees yet.</li>}
              {team.map((s) => <li key={s.id} className="flex items-center justify-between py-2"><span>{s.display_name}</span>
                <span className={`text-xs ${!s.is_active ? "text-stone" : busy.has(s.id) ? "text-clay-dark" : "text-sage"}`}>{!s.is_active ? "Inactive" : busy.has(s.id) ? "Booked today" : "Free"}</span></li>)}
            </ul>
          </Card>)}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Today's schedule" className="xl:col-span-2" action={<Link href={`/business/${id}/calendar`} className="text-xs underline">Open calendar</Link>}>
          {todays.length === 0 ? <p className="text-sm text-stone">Nothing scheduled today.</p> : (
            <ul className="divide-y divide-line">{todays.map((x) => {
              const p = manilaParts(x.starts_at);
              return <li key={x.id}><Link href={`/business/${id}/bookings?appt=${x.id}`} className="flex items-center gap-4 py-3 text-sm hover:bg-ivory">
                <span className="w-14 font-medium tabular-nums">{pad(p.h)}:{pad(p.min)}</span><span className="flex-1">{x.service?.name ?? "Service"}<span className="block text-xs text-stone">{x.staff?.display_name ?? "Unassigned"}</span></span><Badge status={x.status} /></Link></li>; })}</ul>)}
        </Card>
        <Card title="Next appointments">
          {upcoming.length === 0 ? <p className="text-sm text-stone">No confirmed appointments in the next 7 days.</p> : (
            <ul className="space-y-3 text-sm">{upcoming.slice(0, 5).map((x) => <li key={x.id}><Link href={`/business/${id}/bookings?appt=${x.id}`} className="block hover:underline"><span className="font-medium">{formatDateTimeManila(x.starts_at)}</span>
              <span className="block text-xs text-stone">{x.service?.name ?? "Service"}{x.staff ? ` · ${x.staff.display_name}` : ""}</span></Link></li>)}</ul>)}
        </Card>
      </div>

      {!staffView && (
        <Card title="Recent booking activity" action={<Link href={`/business/${id}/bookings`} className="text-xs underline">All bookings</Link>}>
          {recent.length === 0 ? <p className="text-sm text-stone">No bookings yet. They appear here as customers book.</p> : (
            <ul className="divide-y divide-line text-sm">{recent.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>{x.service?.name ?? "Service"} · {formatDateTimeManila(x.starts_at)}<span className="block text-xs text-stone">Booked {formatDateTimeManila(x.created_at)}</span></span><Badge status={x.status} /></li>)}</ul>)}
        </Card>)}
    </div>
  );
}
