import { supabase } from "./supabase";

export type PlanInfo = {
  plan: { code: string; name: string; description: string | null; price_minor: number; currency: string; billing_interval: string } | null;
  status: string | null; periodEnd: string | null; features: { feature_key: string; enabled: boolean; limit_value: number | null }[];
  staffCount: number; serviceCount: number;
};

/** The business's real plan, entitlements and current usage. Readable by the owner only (RLS). */
export async function fetchPlanInfo(businessId: string): Promise<PlanInfo> {
  const sub = await supabase.from("subscriptions").select("status, current_period_end, plans(code, name, description, price_minor, currency, billing_interval, plan_features(feature_key, enabled, limit_value))").eq("business_id", businessId).maybeSingle();
  const [staff, services] = await Promise.all([
    supabase.from("staff_members").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("is_active", true),
    supabase.from("services").select("id", { count: "exact", head: true }).eq("business_id", businessId).eq("is_active", true),
  ]);
  const p = (sub.data as any)?.plans ?? null;
  return { plan: p ? { code: p.code, name: p.name, description: p.description, price_minor: p.price_minor, currency: p.currency, billing_interval: p.billing_interval } : null,
    status: (sub.data as any)?.status ?? null, periodEnd: (sub.data as any)?.current_period_end ?? null, features: p?.plan_features ?? [], staffCount: staff.count ?? 0, serviceCount: services.count ?? 0 };
}
