import { redirect } from "next/navigation";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";

export default async function Customers({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("view_all_appointments")) redirect(`/business/${id}`);
  const [ap, people] = await Promise.all([
    supabase.from("appointments").select("id, customer_user_id, status, starts_at, paid_minor").eq("business_id", id).not("customer_user_id", "is", null).order("starts_at", { ascending: false }).limit(2000),
    supabase.rpc("get_appointment_customers", { p_business: id }),
  ]);
  const name = new Map(((people.data ?? []) as { appointment_id: string; full_name: string | null; phone: string | null }[]).map((p) => [p.appointment_id, p]));
  type C = { name: string; phone: string | null; visits: number; cancelled: number; noShows: number; last: string; next: string | null; paid: number };
  const byUser = new Map<string, C>();
  const nowISO = new Date().toISOString();
  for (const a of (ap.data ?? []) as { id: string; customer_user_id: string; status: string; starts_at: string; paid_minor: number }[]) {
    const p = name.get(a.id);
    const c = byUser.get(a.customer_user_id) ?? { name: p?.full_name ?? "Customer", phone: p?.phone ?? null, visits: 0, cancelled: 0, noShows: 0, last: "", next: null, paid: 0 };
    if (a.status === "completed") { c.visits++; c.paid += a.paid_minor ?? 0; if (!c.last) c.last = a.starts_at; }
    if (a.status.startsWith("cancelled")) c.cancelled++;
    if (a.status === "no_show") c.noShows++;
    if (a.status === "confirmed" && a.starts_at > nowISO && (!c.next || a.starts_at < c.next)) c.next = a.starts_at;
    byUser.set(a.customer_user_id, c);
  }
  const rows = [...byUser.values()].sort((x, y) => (y.last || "").localeCompare(x.last || ""));
  const money = can("view_financials");
  return (
    <div>
      <p className="eyebrow">Customers</p>
      <h1 className="display text-3xl mt-2">Customers</h1>
      <p className="mt-1 text-sm text-stone">Built from your bookings. Phone numbers show only with the customer-contact permission.</p>
      <div className="mt-6 overflow-x-auto border border-line bg-paper">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wider text-stone"><tr><th className="p-3">Customer</th><th className="p-3">Visits</th><th className="p-3">Last visit</th><th className="p-3">Next</th><th className="p-3">Cancelled / no-show</th>{money && <th className="p-3">Paid</th>}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td className="p-5 text-stone" colSpan={6}>No customers yet.</td></tr>}
            {rows.map((c, i) => (
              <tr key={i}><td className="p-3"><span className="font-medium">{c.name}</span>{c.phone && <span className="block text-xs text-stone">{c.phone}</span>}</td><td className="p-3">{c.visits}</td>
                <td className="p-3">{c.last ? formatDateTimeManila(c.last, { timeStyle: undefined }) : "—"}</td><td className="p-3">{c.next ? formatDateTimeManila(c.next) : "—"}</td>
                <td className="p-3">{c.cancelled} / {c.noShows}</td>{money && <td className="p-3">{formatPHP(c.paid)}</td>}</tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
