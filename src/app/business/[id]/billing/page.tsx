import { redirect } from "next/navigation";
import { formatDateTimeManila, formatPHP } from "@/config/locale";
import { requireWorkspace } from "@/lib/business";

const LABEL: Record<string, string> = { max_staff: "Professionals", max_services: "Services", max_portfolio_items: "Portfolio items", ai_receptionist: "AI Receptionist", ai_marketing: "AI Marketing" };
type Feat = { feature_key: string; enabled: boolean; limit_value: number | null };
type Plan = { name: string; description: string | null; price_minor: number; billing_interval: string; plan_features: Feat[] };

export default async function Billing({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws } = await requireWorkspace(id);
  if (ws.role !== "owner") redirect(`/business/${id}`);               // owner only; the subscriptions table is owner-only in RLS too
  const [sub, staff, services] = await Promise.all([
    supabase.from("subscriptions").select("status, current_period_end, plans(name, description, price_minor, billing_interval, plan_features(feature_key, enabled, limit_value))").eq("business_id", id).maybeSingle(),
    supabase.from("staff_members").select("id", { count: "exact", head: true }).eq("business_id", id).eq("is_active", true),
    supabase.from("services").select("id", { count: "exact", head: true }).eq("business_id", id).eq("is_active", true),
  ]);
  const row = sub.data as unknown as { status: string; current_period_end: string | null; plans: Plan | null } | null;
  const plan = row?.plans ?? null;
  const usage: Record<string, number> = { max_staff: staff.count ?? 0, max_services: services.count ?? 0 };
  return (
    <div>
      <p className="eyebrow">Subscription & Billing</p>
      <h1 className="display text-3xl mt-2">Your plan</h1>
      {!plan ? <p className="mt-6 border border-line bg-paper p-6 text-sm text-stone">No plan found for this business.</p> : (<>
        <div className="mt-6 border border-line bg-paper p-5">
          <div className="flex items-center justify-between"><p className="display text-2xl">{plan.name}</p><span className="text-xs uppercase tracking-wider text-stone">{row?.status ?? "active"}</span></div>
          <p className="mt-1 text-sm text-stone">{plan.price_minor === 0 ? "Free" : `${formatPHP(plan.price_minor)} / ${plan.billing_interval}`}{plan.description ? ` · ${plan.description}` : ""}</p>
          {row?.current_period_end && <p className="mt-2 text-xs text-stone">Current period ends {formatDateTimeManila(row.current_period_end, { timeStyle: undefined })}</p>}
        </div>
        <h2 className="mt-8 font-medium">Included in your plan</h2>
        <ul className="mt-3 divide-y divide-line border border-line bg-paper">
          {plan.plan_features.map((f) => (
            <li key={f.feature_key} className="flex items-center justify-between p-4 text-sm">
              <span>{LABEL[f.feature_key] ?? f.feature_key.replace(/_/g, " ")}<span className="block text-xs text-stone">{!f.enabled ? "Not included" : f.limit_value == null ? "Unlimited" : f.feature_key in usage ? `${usage[f.feature_key]} of ${f.limit_value} used` : `Up to ${f.limit_value}`}</span></span>
              <span className="text-xs uppercase tracking-wider text-stone">{f.enabled ? "Included" : "Not included"}</span>
            </li>))}
        </ul></>)}
      <p className="mt-6 border border-line bg-paper p-4 text-sm text-stone">Plan changes and payment methods will be available once online billing is switched on. Nothing is charged today.</p>
    </div>
  );
}
