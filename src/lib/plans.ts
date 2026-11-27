import { createClient } from "@/utils/supabase/server";

export type PublicPlan = { code: string; name: string; description: string | null; price_minor: number };

/** Plans are data (public-read via RLS). Returns [] if the DB is unreachable or unmigrated. */
export async function getPublicPlans(): Promise<PublicPlan[]> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("plans").select("code, name, description, price_minor").order("sort_order");
    return data ?? [];
  } catch {
    return [];
  }
}
