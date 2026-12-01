import Link from "next/link";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";
import { BookingActions } from "./Actions";

type Appt = { id: string; reference: string; starts_at: string; ends_at: string; status: string; price_minor: number | null; deposit_minor: number; paid_minor: number; notes: string | null;
  service: { name: string } | null; staff: { display_name: string } | null };

export default async function Bookings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const { id } = await params;
  const view = (await searchParams).view === "past" ? "past" : "upcoming";
  const { supabase, ws, can } = await requireWorkspace(id);
  const now = new Date().toISOString();
  let q = supabase.from("appointments")
    .select("id, reference, starts_at, ends_at, status, price_minor, deposit_minor, paid_minor, notes, service:services(name), staff:staff_members(display_name)").eq("business_id", id);
  q = view === "past" ? q.lt("starts_at", now).order("starts_at", { ascending: false }).limit(50) : q.gte("starts_at", now).order("starts_at").limit(100);
  const [{ data }, people] = await Promise.all([q, supabase.rpc("get_appointment_customers", { p_business: id })]);
  const who = new Map(((people.data ?? []) as { appointment_id: string; full_name: string | null; phone: string | null }[]).map((p) => [p.appointment_id, p]));
  const rows = (data ?? []) as unknown as Appt[];
  const staff = ws.role === "staff";
  const tab = (v: string, label: string) => <Link href={`/business/${id}/bookings?view=${v}`} className={`px-4 py-2 text-sm ${view === v ? "bg-ink text-ivory" : "border border-line"}`}>{label}</Link>;
  return (
    <div>
      <p className="eyebrow">{staff ? "My appointments" : "Bookings"}</p>
      <h1 className="display text-3xl mt-2">{staff ? "My appointments" : "Bookings"}</h1>
      <p className="mt-1 text-sm text-stone">Bookings are confirmed automatically when the customer completes the booking. Changes here appear in the mobile app straight away.</p>
      <div className="mt-6 flex gap-2">{tab("upcoming", "Upcoming")}{tab("past", "Past")}</div>
      <ul className="mt-5 space-y-3">
        {rows.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No {view} bookings.</li>}
        {rows.map((r) => {
          const c = who.get(r.id);
          const live = r.status === "confirmed" && new Date(r.starts_at) > new Date();
          return (
            <li key={r.id} className="border border-line bg-paper p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-medium">{formatDateTimeManila(r.starts_at)}</p>
                  <p className="text-sm text-stone">{r.service?.name ?? "Service"}{r.staff ? ` · ${r.staff.display_name}` : ""}</p></div>
                <span className="text-xs uppercase tracking-wider text-stone">{r.status.replace(/_/g, " ")}</span>
              </div>
              <p className="mt-2 text-sm">{c?.full_name ?? "Customer"}{c?.phone ? ` · ${c.phone}` : ""}</p>
              <p className="mt-1 text-xs text-stone">Ref {r.reference}{can("view_financials") && r.price_minor ? ` · ${formatPHP(r.price_minor)} · paid ${formatPHP(r.paid_minor)}` : ""}</p>
              {r.notes && <p className="mt-2 text-sm text-stone">“{r.notes}”</p>}
              {(r.status === "confirmed") && (view === "past" || live) && <BookingActions businessId={id} id={r.id} canManage={can("manage_appointments")} canMark={can("mark_appointments")} />}
            </li>);
        })}
      </ul>
    </div>
  );
}
