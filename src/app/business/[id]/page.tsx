import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { manilaDay, manilaMonth, requireWorkspace } from "@/lib/business";

type Row = { id: string; starts_at: string; ends_at: string; status: string; paid_minor: number; price_minor: number | null; customer_user_id: string | null; service: { name: string } | null; staff: { display_name: string } | null };

export default async function Overview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, can } = await requireWorkspace(id);
  const staff = ws.role === "staff";
  const today = manilaDay(), month = manilaMonth(), next7 = manilaDay(new Date(), 7);
  // RLS decides what rows come back: owners/managers see the business, staff see only their own appointments.
  const sel = "id, starts_at, ends_at, status, paid_minor, price_minor, customer_user_id, service:services(name), staff:staff_members(display_name)";
  const [t, m, up, team] = await Promise.all([
    supabase.from("appointments").select(sel).eq("business_id", id).gte("starts_at", today.from).lt("starts_at", today.to).order("starts_at"),
    supabase.from("appointments").select("id, status, paid_minor, price_minor, customer_user_id, starts_at").eq("business_id", id).gte("starts_at", month.from).lt("starts_at", month.to),
    supabase.from("appointments").select(sel).eq("business_id", id).eq("status", "confirmed").gte("starts_at", new Date().toISOString()).lt("starts_at", next7.to).order("starts_at").limit(8),
    staff ? Promise.resolve({ data: null }) : supabase.from("staff_members").select("id, display_name, is_active").eq("business_id", id).is("removed_at", null).order("sort_order"),
  ]);
  const todays = (t.data ?? []) as unknown as Row[], monthly = (m.data ?? []) as unknown as (Row & { customer_user_id: string | null })[], upcoming = (up.data ?? []) as unknown as Row[];
  const count = (rows: { status: string }[], f: (s: string) => boolean) => rows.filter((r) => f(r.status)).length;
  const money = can("view_financials");
  const revToday = todays.reduce((a, r) => a + (r.paid_minor ?? 0), 0), revMonth = monthly.reduce((a, r) => a + (r.paid_minor ?? 0), 0);
  const customers = new Set(monthly.map((r) => r.customer_user_id).filter(Boolean)).size;
  const next = upcoming[0];
  const stats: [string, string][] = [
    ["Today's appointments", String(count(todays, (s) => ["confirmed", "completed", "pending_payment"].includes(s)))],
    ["Completed today", String(count(todays, (s) => s === "completed"))],
    ["Cancelled today", String(count(todays, (s) => s.startsWith("cancelled")))],
    ["Upcoming (7 days)", String(upcoming.length)],
    ...(staff ? [] : [["Active customers this month", String(customers)] as [string, string]]),
    ...(money ? [["Deposits received today", formatPHP(revToday)] as [string, string], ["Deposits received this month", formatPHP(revMonth)] as [string, string]] : []),
  ];
  const teamRows = (team.data ?? []) as { id: string; display_name: string; is_active: boolean }[];
  const busy = new Set(todays.filter((r) => r.status === "confirmed").map((r) => (r.staff as { display_name: string } | null)?.display_name));
  return (
    <div>
      <p className="eyebrow">{staff ? "My dashboard" : "Overview"}</p>
      <h1 className="display text-3xl mt-2">{ws.name}</h1>
      <p className="mt-1 text-sm text-stone">{formatDateTimeManila(new Date(), { timeStyle: undefined, dateStyle: "full" })}</p>

      <dl className="mt-8 grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-3">
        {stats.map(([k, v]) => <div key={k} className="bg-paper p-5"><dt className="text-xs text-stone">{k}</dt><dd className="display mt-2 text-3xl">{v}</dd></div>)}
      </dl>
      {!money && !staff && <p className="mt-2 text-xs text-stone">Revenue figures are hidden because you don&apos;t have the financials permission.</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="font-medium">Next appointment</h2>
          {next ? <div className="mt-3 border border-line bg-paper p-5"><p className="display text-2xl">{formatDateTimeManila(next.starts_at)}</p>
            <p className="mt-1 text-sm text-stone">{next.service?.name ?? "Service"}{next.staff ? ` · ${next.staff.display_name}` : ""}</p></div>
            : <p className="mt-3 border border-line bg-paper p-5 text-sm text-stone">No upcoming confirmed appointments in the next 7 days.</p>}
          <h2 className="mt-8 font-medium">Today</h2>
          <ul className="mt-3 divide-y divide-line border border-line bg-paper">
            {todays.length === 0 && <li className="p-5 text-sm text-stone">Nothing scheduled today.</li>}
            {todays.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                <span><span className="font-medium">{formatDateTimeManila(r.starts_at, { dateStyle: undefined })}</span> · {r.service?.name ?? "Service"}{r.staff ? ` · ${r.staff.display_name}` : ""}</span>
                <span className="text-xs uppercase tracking-wider text-stone">{r.status.replace(/_/g, " ")}</span>
              </li>))}
          </ul>
        </section>
        {!staff && (
          <section>
            <h2 className="font-medium">Staff availability today</h2>
            <ul className="mt-3 divide-y divide-line border border-line bg-paper">
              {teamRows.length === 0 && <li className="p-5 text-sm text-stone">No staff yet.</li>}
              {teamRows.map((s) => (
                <li key={s.id} className="flex items-center justify-between p-4 text-sm"><span>{s.display_name}</span>
                  <span className="text-xs text-stone">{!s.is_active ? "Inactive" : busy.has(s.display_name) ? "Booked today" : "Free"}</span></li>))}
            </ul>
          </section>)}
      </div>
    </div>
  );
}
