import { supabase } from "./supabase";
import { fetchAvailableSlots } from "./data";
import type { Reason } from "./matching-core";
export * from "./matching-core";

export type MatchService = { id: string; name: string; price_minor: number; duration_minutes: number };
export type MatchPost = { id: string; image_url: string; title: string | null };
export type Match = {
  business_id: string; slug: string; name: string; city: string | null; is_verified: boolean; cover_image_url: string | null;
  avg_rating: number; review_count: number; distance_km: number | null; reasons: Reason[]; score: number;
  portfolio: MatchPost[]; services: MatchService[]; price_from_minor: number | null;
};
export type MatchInput = { post?: string; category?: string; terms?: string[]; near?: { lat: number; lng: number } | null; limit?: number; offset?: number };

/** One server call (match_professionals). Published, bookable businesses with a real matching service only; ratings and prices are the database's own. */
export async function matchProfessionals(i: MatchInput): Promise<Match[]> {
  const { data, error } = await supabase.rpc("match_professionals", {
    p_post: i.post ?? null, p_category: i.category ?? null, p_terms: i.terms ?? [],
    p_lat: i.near?.lat ?? null, p_lng: i.near?.lng ?? null, p_radius_km: null, p_limit: i.limit ?? 8, p_offset: i.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Match[]).map((m) => ({ ...m, avg_rating: Number(m.avg_rating ?? 0), review_count: Number(m.review_count ?? 0) }));
}

const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(d);
/** The earliest open slot in the next 3 days for one service, or null. Uses the booking system's own availability function. */
export async function nextSlot(businessId: string, serviceId: string): Promise<string | null> {
  for (let d = 0; d < 3; d++) {
    const s = await fetchAvailableSlots(businessId, serviceId, ymd(new Date(Date.now() + d * 86400000)));
    const future = s.map((x) => x.slot_start).filter((t) => new Date(t).getTime() > Date.now()).sort();
    if (future.length) return future[0];
  }
  return null;
}
