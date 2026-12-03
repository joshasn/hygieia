import Link from "next/link";
import { Badge, Card } from "@/components/business/Charts";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { manilaMidnight, manilaParts, addDaysYMD, pad, requireWorkspace, validYMD } from "@/lib/business";
import { Panel } from "../calendar/Panel";

type Appt = { id: string; reference: string; starts_at: string; ends_at: string; status: string; payment_status: string; price_minor: number | null; deposit_minor: number; paid_minor: number; refund_due_minor: number; notes: string | null;
  service_id: string | null; staff_id: string | null; service: { name: string } | null; staff: { display_name: string } | null };
const TABS: [string, string][] = [["all", "All"], ["upcoming", "Upcoming"], ["confirmed", "Confirmed"], ["completed", "Completed"], ["cancelled", "Cancelled"], ["no_show", "No-show"], ["pending_payment", "Pending payment"]];
const PAGE = 25;

export default async function Bookings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; q?: string; service?: string; staff?: string; date?: string; page?: string; appt?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "all";
  const q = (sp.q ?? "").trim().toLowerCase(), page = Math.max(1, Number(sp.page) || 1);
  const { supabase, ws, can } = await requireWorkspace(id);
  const own = ws.role === "staff", money = can("view_financials") || !own;
  const now = new Date().toISOString();

  let aq = supabase.from("appointments").select("id, reference, starts_at, ends_at, status, payment_status, price_minor, deposit_minor, paid_minor, refund_due_minor, notes, service_id, staff_id, service:services(name), staff:staff_members(display_name)").eq("business_id", id);
  if (tab === "upcoming") aq = aq.gte("starts_at", now).in("status", ["confirmed", "pending_payment"]);
  else if (tab === "cancelled") aq = aq.like("status", "cancelled%");
  else if (tab !== "all") aq = aq.eq("status", tab);
  if (sp.service) aq = aq.eq("service_id", sp.service);
  if (sp.staff && !own) aq = aq.eq("staff_id", sp.staff);
  if (sp.date) { const d = validYMD(sp.date); aq = aq.gte("starts_at", manilaMidnight(d).toISOString()).lt("starts_at", manilaMidnight(addDaysYMD(d, 1)).toISOString()); }
  aq = aq.order("starts_at", { ascending: tab === "upcoming" }).limit(600);
  const [a, people, sv, st] = await Promise.all([
    aq, supabase.rpc("get_appointment_customers", { p_business: id }),
    supabase.from("services").select("id, name").eq("business_id", id).order("name"),
    own ? Promise.resolve({ data: [] }) : supabase.from("staff_members").select("id, display_name").eq("business_id", id).is("removed_at", null).order("sort_order"),
  ]);
  const who = new Map(((people.data ?? []) as { appointment_id: string; full_name: string | null; phone: string | null }[]).map((p) => [p.appointment_id, p]));
  let rows = (a.data ?? []) as unknown as Appt[];
  if (q) rows = rows.filter((r) => r.reference.toLowerCase().includes(q) || (who.get(r.id)?.full_name ?? "").toLowerCase().includes(q));
  const total = rows.length, pages = Math.max(1, Math.ceil(total / PAGE)), cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PAGE, cur * PAGE);
  const sel = sp.appt ? (rows.find((r) => r.id === sp.appt) ?? ((await supabase.from("appointments").select("id, reference, starts_at, ends_at, status, payment_status, price_minor, deposit_minor, paid_minor, refund_due_minor, notes, service_id, staff_id, service:services(name), staff:staff_members(display_name)").eq("id", sp.appt).eq("business_id", id).maybeSingle()).data as unknown as Appt | null)) : null;
  const staffList = (st.data ?? []) as { id: string; display_name: string }[];

  const href = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); const m = { tab, q: sp.q, service: sp.service, staff: sp.staff, date: sp.date, ...o }; Object.entries(m).forEach(([k, v]) => { if (v && !(k === "tab" && v === "all")) p.set(k, v); }); const s = p.toString(); return `/business/${id}/bookings${s ? `?${s}` : ""}`; };
  const field = "h-9 border border-line bg-paper px-2 text-sm";
  const local = (iso: string) => { const p = manilaParts(iso); return `${p.ymd}T${pad(p.h)}:${pad(p.min)}`; };
  const mins = (x: Appt) => Math.round((new Date(x.ends_at).getTime() - new Date(x.starts_at).getTime()) / 60000);
  const sc = sel ? who.get(sel.id) : undefined;

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight">{own ? "My appointments" : "Bookings"}</h1>
        <p className="text-sm text-stone">Bookings confirm automatically when the customer completes the booking. Changes here appear in the mobile app straight away.</p></div>

      <div className="flex flex-wrap gap-1 border-b border-line" role="tablist" aria-label="Booking status">
        {TABS.map(([k, l]) => <Link key={k} role="tab" aria-selected={tab === k} href={href({ tab: k, page: undefined, appt: undefined })} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? "border-clay font-medium text-ink" : "border-transparent text-stone hover:text-ink"}`}>{l}</Link>)}
      </div>

      <form className="flex flex-wrap items-center gap-2" action={`/business/${id}/bookings`}>
        {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
        <input name="q" defaultValue={sp.q} placeholder="Customer name or reference" className={`${field} w-60`} aria-label="Search bookings" />
        <select name="service" defaultValue={sp.service ?? ""} className={field} aria-label="Service"><option value="">All services</option>{((sv.data ?? []) as { id: string; name: string }[]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {!own && <select name="staff" defaultValue={sp.staff ?? ""} className={field} aria-label="Employee"><option value="">All employees</option>{staffList.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}</select>}
        <input type="date" name="date" defaultValue={sp.date} className={field} aria-label="Date" />
        <button className="h-9 bg-ink px-4 text-sm text-ivory">Filter</button>
        {(sp.q || sp.service || sp.staff || sp.date) && <Link href={href({ q: undefined, service: undefined, staff: undefined, date: undefined, page: undefined })} className="text-sm underline">Clear</Link>}
      </form>

      <div className={`grid gap-6 ${sel ? "xl:grid-cols-[1fr_22rem]" : ""}`}>
        <Card className="min-w-0 !p-0">
          <div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory text-xs uppercase tracking-wider text-stone"><tr>
                <th className="px-4 py-2.5">Customer</th><th className="px-3 py-2.5">Service</th><th className="px-3 py-2.5">When</th>{money && <th className="hidden px-3 py-2.5 lg:table-cell">Price</th>}<th className="px-3 py-2.5">Status</th></tr></thead>
              <tbody className="divide-y divide-line">
                {shown.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-stone">No bookings match.</td></tr>}
                {shown.map((r) => {
                  const c = who.get(r.id), t = formatDateTimeManila(r.starts_at, { dateStyle: undefined, timeStyle: undefined, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
                  return (
                    <tr key={r.id} className={`hover:bg-ivory ${sel?.id === r.id ? "bg-sand/50" : ""}`}>
                      <td className="px-4 py-2.5"><Link href={href({ appt: r.id })} scroll={false} className="font-medium hover:underline">{c?.full_name ?? "Customer"}</Link><span className="block text-xs text-stone">{r.reference}</span></td>
                      <td className="px-3 py-2.5">{r.service?.name ?? "—"}<span className="block text-xs text-stone">{r.staff?.display_name ?? "Unassigned"} · {mins(r)} min</span></td>
                      <td className="px-3 py-2.5">{t}</td>
                      {money && <td className="hidden px-3 py-2.5 lg:table-cell">{r.price_minor ? formatPHP(r.price_minor) : "—"}<span className="mt-0.5 block"><Badge status={r.payment_status} /></span></td>}
                      <td className="px-3 py-2.5"><Badge status={r.status} /></td>
                    </tr>);
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-stone">
            <span>{total} booking{total === 1 ? "" : "s"}{total >= 600 ? " (showing the latest 600)" : ""}</span>
            <span className="flex items-center gap-3">{cur > 1 && <Link className="underline" href={href({ page: String(cur - 1) })}>Previous</Link>}Page {cur} of {pages}{cur < pages && <Link className="underline" href={href({ page: String(cur + 1) })}>Next</Link>}</span>
          </div>
        </Card>

        {sel && (
          <aside className="h-fit border border-line bg-paper p-5 xl:sticky xl:top-20" aria-label="Booking details">
            <div className="flex items-start justify-between"><p className="text-xs uppercase tracking-wider text-stone">Booking {sel.reference}</p><Link href={href({ appt: undefined })} className="text-xs underline">Close</Link></div>
            <p className="mt-2 text-lg font-semibold">{formatDateTimeManila(sel.starts_at)}</p>
            <div className="mt-1 flex gap-2"><Badge status={sel.status} />{money && <Badge status={sel.payment_status} />}</div>
            <dl className="mt-4 space-y-2 text-sm">
              {([["Customer", `${sc?.full_name ?? "Customer"}${sc?.phone ? ` · ${sc.phone}` : ""}`], ["Service", `${sel.service?.name ?? "—"} · ${mins(sel)} min`], ["Professional", sel.staff?.display_name ?? "Unassigned"],
                ...(money ? [["Price", sel.price_minor ? formatPHP(sel.price_minor) : "—"], ["Deposit", sel.deposit_minor ? formatPHP(sel.deposit_minor) : "None"], ["Paid", formatPHP(sel.paid_minor)], ...(sel.refund_due_minor ? [["Refund due", formatPHP(sel.refund_due_minor)]] : [])] : [])] as [string, string][]).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-stone">{k}</dt><dd className="text-right">{v}</dd></div>))}
              {sel.notes && <div><dt className="text-stone">Customer note</dt><dd className="mt-0.5">“{sel.notes}”</dd></div>}
            </dl>
            <Panel businessId={id} id={sel.id} startsLocal={local(sel.starts_at)} staffId={sel.staff_id} staff={staffList} canManage={can("manage_appointments")} canMark={can("mark_appointments")} canCancel={can("cancel_bookings")} status={sel.status} closeHref={href({ appt: undefined })} />
          </aside>)}
      </div>
    </div>
  );
}
