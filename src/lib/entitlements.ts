import "server-only";
import { createClient } from "@/utils/supabase/server";

export type Entitlements = {
  planCode: string;
  has: (feature: string) => boolean;
  limit: (feature: string) => number | null; // null = unlimited
};

/**
 * Entitlements are read from plans/plan_features (data), never hardcoded in the UI.
 * Changing pricing or limits is a database change, not a deploy.
 */
export async function getEntitlements(businessId: string): Promise<Entitlements | null> {
  const supabase = await createClient();
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("status, plan:plans(code, plan_features(feature_key, enabled, limit_value))")
    .eq("business_id", businessId)
    .maybeSingle();
  const plan = sub?.plan as unknown as
    | { code: string; plan_features: { feature_key: string; enabled: boolean; limit_value: number | null }[] }
    | null;
  if (!plan || !["active", "trialing"].includes(sub!.status)) return null;
  const map = new Map(plan.plan_features.map((f) => [f.feature_key, f]));
  return {
    planCode: plan.code,
    has: (k) => map.get(k)?.enabled ?? false,
    limit: (k) => map.get(k)?.limit_value ?? null,
  };
}
