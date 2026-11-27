import "server-only";
import { createClient } from "@/utils/supabase/server";

export type Membership = {
  role: "owner" | "manager" | "staff";
  business: { id: string; name: string; slug: string };
};

export async function getCurrentUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

/**
 * Workspaces the current user belongs to. Backed by RLS on business_members + businesses,
 * so a user can never see memberships that aren't theirs even if this code is misused.
 */
export async function getMemberships(userId: string): Promise<Membership[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("business_members")
    .select("role, business:businesses(id, name, slug)")
    .eq("user_id", userId);
  return (data ?? [])
    .filter((m) => m.business)
    .map((m) => ({ role: m.role, business: m.business as unknown as Membership["business"] }));
}

/** Server-side authorisation gate for business routes. Returns null when not a member. */
export async function requireMembership(slug: string, userId: string): Promise<Membership | null> {
  const all = await getMemberships(userId);
  return all.find((m) => m.business.slug === slug) ?? null;
}
