import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { ServiceForm, ServiceRow, type Svc } from "./Client";

export default async function Services({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("manage_services")) redirect(`/business/${id}`);
  const [sv, st, link] = await Promise.all([
    supabase.from("services").select("id, name, description, price_minor, duration_minutes, buffer_before_minutes, buffer_after_minutes, is_active").eq("business_id", id).order("created_at"),
    supabase.from("staff_members").select("id, display_name").eq("business_id", id).eq("is_active", true).is("removed_at", null).order("sort_order"),
    supabase.from("service_staff").select("service_id, staff_id"),
  ]);
  const staff = (st.data ?? []) as { id: string; display_name: string }[];
  const byService = new Map<string, string[]>();
  for (const l of (link.data ?? []) as { service_id: string; staff_id: string }[]) byService.set(l.service_id, [...(byService.get(l.service_id) ?? []), l.staff_id]);
  const services = ((sv.data ?? []) as Omit<Svc, "staffIds">[]).map((s) => ({ ...s, staffIds: byService.get(s.id) ?? [] }));
  return (
    <div>
      <p className="eyebrow">Services</p>
      <h1 className="display text-3xl mt-2">Services & pricing</h1>
      <p className="mt-1 text-sm text-stone">Prices are in Philippine pesos. Changes appear in the customer marketplace and the mobile app straight away. Deposits are set for the whole business in booking rules.</p>
      <h2 className="mt-8 font-medium">Add a service</h2>
      <div className="mt-3"><ServiceForm businessId={id} staff={staff} /></div>
      <h2 className="mt-8 font-medium">Your services ({services.length})</h2>
      <ul className="mt-3 space-y-3">
        {services.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No services yet.</li>}
        {services.map((s) => <ServiceRow key={s.id} businessId={id} svc={s} staff={staff} />)}
      </ul>
    </div>
  );
}
