import Link from "next/link";
import { formatDateTimeManila } from "@/config/locale";
import { addDaysYMD, manilaMidnight, manilaParts, manilaYMD, pad, requireWorkspace, validYMD } from "@/lib/business";
import { Panel } from "./Panel";

type Appt = { id: string; reference: string; starts_at: string; ends_at: string; status: string; staff_id: string | null; notes: string | null; service: { name: string } | null; staff: { display_name: string } | null };
type Blocked = { id: string; starts_at: string; ends_at: string; reason: string | null; staff_id: string | null };

const H0 = 7, H1 = 21, PX = 48;                                   // visible grid hours (Manila) and pixels per hour
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHOWN = ["confirmed", "completed", "no_show", "pending_payment"];
const TONE: Record<string, string> = { confirmed: "bg-sand border-clay", completed: "bg-sage/15 border-sage", no_show: "bg-danger/10 border-danger", pending_payment: "bg-ivory border-stone border-dashed" };

export default async function Calendar({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; date?: string; staff?: string; appt?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const view = sp.view === "week" || sp.view === "month" ? sp.view : "day";
  const date = validYMD(sp.date);
  const { supabase, ws, can } = await requireWorkspace(id);
  const own = ws.role === "staff";
  const staffFilter = own ? ws.staff_id ?? "" : sp.staff ?? "";

  // visible range, Manila time
  const d0 = manilaMidnight(date), dow = manilaParts(d0.toISOString()).dow;
  let from = date, days = 1;
  if (view === "week") { from = addDaysYMD(date, -((dow + 6) % 7)); days = 7; }
  if (view === "month") { const f = `${date.slice(0, 8)}01`; const fd = manilaParts(manilaMidnight(f).toISOString()).dow; from = addDaysYMD(f, -((fd + 6) % 7)); days = 42; }
  const rangeFrom = manilaMidnight(from).toISOString(), rangeTo = manilaMidnight(addDaysYMD(from, days)).toISOString();

  let aq = supabase.from("appointments").select("id, reference, starts_at, ends_at, status, staff_id, notes, service:services(name), staff:staff_members(display_name)")
    .eq("business_id", id).in("status", SHOWN).gte("starts_at", rangeFrom).lt("starts_at", rangeTo).order("starts_at");
  if (staffFilter) aq = aq.eq("staff_id", staffFilter);
  const [a, st, bl, cust] = await Promise.all([
    aq,
    supabase.from("staff_members").select("id, display_name").eq("business_id", id).eq("is_active", true).is("removed_at", null).order("sort_order"),
    supabase.from("blocked_dates").select("id, starts_at, ends_at, reason, staff_id").eq("business_id", id).lt("starts_at", rangeTo).gt("ends_at", rangeFrom),
    supabase.rpc("get_appointment_customers", { p_business: id }),
  ]);
  const appts = (a.data ?? []) as unknown as Appt[];
  const staff = (st.data ?? []) as { id: string; display_name: string }[];
  const blocked = (bl.data ?? []) as Blocked[];
  const who = new Map(((cust.data ?? []) as { appointment_id: string; full_name: string | null; phone: string | null }[]).map((p) => [p.appointment_id, p]));

  const base = `/business/${id}/calendar`;
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams({ view, date, ...(staffFilter && !own ? { staff: staffFilter } : {}), ...o }); [...p.keys()].forEach((k) => !p.get(k) && p.delete(k)); return `${base}?${p}`; };
  const step = view === "day" ? 1 : view === "week" ? 7 : 0;
  const prev = view === "month" ? addDaysYMD(`${date.slice(0, 8)}01`, -1) : addDaysYMD(date, -step);
  const nextD = view === "month" ? addDaysYMD(`${date.slice(0, 8)}01`, 32) : addDaysYMD(date, step);
  const title = view === "month" ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "long", year: "numeric" }).format(d0)
    : view === "week" ? `${formatDateTimeManila(manilaMidnight(from), { timeStyle: undefined, dateStyle: "medium" })} – ${formatDateTimeManila(manilaMidnight(addDaysYMD(from, 6)), { timeStyle: undefined, dateStyle: "medium" })}`
    : formatDateTimeManila(d0, { timeStyle: undefined, dateStyle: "full" });

  const block = (x: Appt) => {
    const s = manilaParts(x.starts_at), mins = (new Date(x.ends_at).getTime() - new Date(x.starts_at).getTime()) / 60000;
    const top = Math.max(0, (s.h + s.min / 60 - H0) * PX), height = Math.max(22, (mins / 60) * PX - 2);
    const c = who.get(x.id);
    return (
      <Link key={x.id} href={qs({ appt: x.id })} style={{ top, height }} className={`absolute inset-x-0.5 overflow-hidden border-l-2 px-1.5 py-0.5 text-[11px] leading-tight hover:ring-1 hover:ring-ink ${TONE[x.status] ?? "bg-ivory border-line"}`}>
        <span className="font-medium">{pad(s.h)}:{pad(s.min)}</span> {x.service?.name ?? "Service"}<span className="block truncate text-stone">{c?.full_name ?? "Customer"}</span>
      </Link>);
  };
  const blockedFor = (col: { day?: string; staffId?: string | null }) => blocked.filter((b) => (!b.staff_id || !col.staffId || b.staff_id === col.staffId)).filter((b) => {
    if (col.day) { const s = manilaMidnight(col.day).getTime(); return new Date(b.starts_at).getTime() < s + 86400000 && new Date(b.ends_at).getTime() > s; } return true; });
  const shade = (b: Blocked, day: string) => {
    const s = manilaMidnight(day).getTime(), top = Math.max(0, (new Date(b.starts_at).getTime() - s) / 3600000 - H0) * PX, end = Math.min(H1, (new Date(b.ends_at).getTime() - s) / 3600000);
    const h = (end - H0) * PX - top; if (h <= 0) return null;
    return <div key={b.id} title={b.reason ?? "Unavailable"} style={{ top, height: h }} className="pointer-events-none absolute inset-x-0 bg-stone/10 [background-image:repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(0,0,0,.04)_6px,rgba(0,0,0,.04)_12px)]" />;
  };
  const gutter = (
    <div className="w-12 shrink-0 text-right text-[10px] text-stone" style={{ height: (H1 - H0) * PX }}>
      {Array.from({ length: H1 - H0 }, (_, i) => <div key={i} style={{ height: PX }} className="-mt-1.5 pr-1">{pad(H0 + i)}:00</div>)}
    </div>);
  const lines = <div className="pointer-events-none absolute inset-0">{Array.from({ length: H1 - H0 }, (_, i) => <div key={i} style={{ height: PX }} className="border-t border-line" />)}</div>;

  let grid: React.ReactNode;
  if (view === "month") {
    const cells = Array.from({ length: 42 }, (_, i) => addDaysYMD(from, i));
    grid = (
      <div className="grid grid-cols-7 gap-px border border-line bg-line text-sm">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-ivory px-2 py-1 text-xs text-stone">{d}</div>)}
        {cells.map((d) => {
          const n = appts.filter((x) => manilaParts(x.starts_at).ymd === d).length, cur = d.slice(0, 7) === date.slice(0, 7);
          return <Link key={d} href={qs({ view: "day", date: d })} className={`min-h-20 bg-paper p-2 hover:bg-ivory ${cur ? "" : "text-stone/50"} ${d === manilaYMD() ? "ring-1 ring-inset ring-clay" : ""}`}>
            <span>{Number(d.slice(8))}</span>{n > 0 && <span className="mt-1 block text-xs font-medium text-clay-dark">{n} booking{n > 1 ? "s" : ""}</span>}</Link>;
        })}
      </div>);
  } else {
    const cols = view === "week"
      ? Array.from({ length: 7 }, (_, i) => { const d = addDaysYMD(from, i); return { key: d, label: `${DOW[manilaParts(manilaMidnight(d).toISOString()).dow]} ${Number(d.slice(8))}`, day: d, items: appts.filter((x) => manilaParts(x.starts_at).ymd === d), staffId: staffFilter || null }; })
      : [...(staffFilter ? staff.filter((s) => s.id === staffFilter) : staff).map((s) => ({ key: s.id, label: s.display_name, day: date, items: appts.filter((x) => x.staff_id === s.id), staffId: s.id as string | null })),
         ...(!staffFilter && appts.some((x) => !x.staff_id) ? [{ key: "none", label: "Unassigned", day: date, items: appts.filter((x) => !x.staff_id), staffId: null as string | null }] : [])];
    grid = (
      <div className="overflow-x-auto border border-line bg-paper">
        <div className="flex" style={{ minWidth: Math.max(640, cols.length * 140 + 48) }}>
          <div className="w-12 shrink-0 border-r border-line"><div className="h-9 border-b border-line" />{gutter}</div>
          {cols.map((c) => (
            <div key={c.key} className="min-w-0 flex-1 border-r border-line last:border-r-0">
              <div className="flex h-9 items-center justify-center border-b border-line px-1 text-xs font-medium"><span className="truncate">{c.label}</span></div>
              <div className="relative" style={{ height: (H1 - H0) * PX }}>{lines}{blockedFor(c).map((b) => shade(b, c.day))}{c.items.map(block)}</div>
            </div>))}
          {cols.length === 0 && <p className="p-6 text-sm text-stone">No active employees yet.</p>}
        </div>
      </div>);
  }

  const sel = appts.find((x) => x.id === sp.appt);
  const pick = sel ? who.get(sel.id) : undefined;
  const viewTab = (v: string, l: string) => <Link href={qs({ view: v, appt: undefined })} className={`px-3 py-1.5 text-sm ${view === v ? "bg-ink text-ivory" : "border border-line"}`}>{l}</Link>;
  const local = (iso: string) => { const p = manilaParts(iso); return `${p.ymd}T${pad(p.h)}:${pad(p.min)}`; };
  return (
    <div>
      <p className="eyebrow">{own ? "My schedule" : "Calendar"}</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="display text-3xl">{title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={qs({ date: prev, appt: undefined })} className="border border-line px-3 py-1.5 text-sm" aria-label="Previous">‹</Link>
          <Link href={qs({ date: manilaYMD(), appt: undefined })} className="border border-line px-3 py-1.5 text-sm">Today</Link>
          <Link href={qs({ date: nextD, appt: undefined })} className="border border-line px-3 py-1.5 text-sm" aria-label="Next">›</Link>
          <span className="mx-1" />{viewTab("day", "Day")}{viewTab("week", "Week")}{viewTab("month", "Month")}
        </div>
      </div>
      {!own && staff.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <Link href={qs({ staff: "", appt: undefined })} className={`px-3 py-1 ${!staffFilter ? "bg-sand font-medium" : "border border-line"}`}>All employees</Link>
          {staff.map((s) => <Link key={s.id} href={qs({ staff: s.id, appt: undefined })} className={`px-3 py-1 ${staffFilter === s.id ? "bg-sand font-medium" : "border border-line"}`}>{s.display_name}</Link>)}
        </div>)}
      <p className="mt-3 text-xs text-stone">Times are Philippine time (Asia/Manila). Shaded areas are blocked dates, holidays or approved time off. New bookings arrive from customers and are confirmed automatically.</p>
      <div className="mt-4 grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="min-w-0">{grid}</div>
        {sel && (
          <aside className="h-fit border border-line bg-paper p-5">
            <p className="eyebrow">Appointment</p>
            <p className="display mt-1 text-xl">{formatDateTimeManila(sel.starts_at)}</p>
            <p className="mt-1 text-sm">{sel.service?.name ?? "Service"}{sel.staff ? ` · ${sel.staff.display_name}` : ""}</p>
            <p className="mt-1 text-sm text-stone">{pick?.full_name ?? "Customer"}{pick?.phone ? ` · ${pick.phone}` : ""}</p>
            <p className="mt-1 text-xs text-stone">Ref {sel.reference} · {sel.status.replace(/_/g, " ")}</p>
            {sel.notes && <p className="mt-2 text-sm text-stone">“{sel.notes}”</p>}
            <Panel businessId={id} id={sel.id} startsLocal={local(sel.starts_at)} staffId={sel.staff_id} staff={staff} canManage={can("manage_appointments")} canMark={can("mark_appointments")} canCancel={can("cancel_bookings")} status={sel.status} closeHref={qs({ appt: undefined })} />
          </aside>)}
      </div>
    </div>
  );
}
