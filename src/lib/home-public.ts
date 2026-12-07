import { createClient } from "@/utils/supabase/server";
import { browse, type Post } from "@/lib/inspiration-public";

/** Public reads for the front page. Everything is published, approved content; nothing is invented. */
export const HOME_CATEGORIES = [{ slug: "nails", name: "Nails" }, { slug: "hair", name: "Hair" }, { slug: "lashes", name: "Lashes" }, { slug: "tattoos", name: "Tattoos" }] as const;

/** One real published image per category (null when nobody has published work there yet). */
export async function categoryCovers(): Promise<Record<string, string | null>> {
  const rows = await Promise.all(HOME_CATEGORIES.map(async (c) => [c.slug, (await browse({ category: c.slug, limit: 1 }).catch(() => []))[0]?.image_url ?? null] as const));
  return Object.fromEntries(rows);
}

export async function trending(n = 12): Promise<{ posts: Post[]; error: boolean }> {
  try { return { posts: await browse({ limit: n }), error: false }; } catch { return { posts: [], error: true }; }
}

export type Featured = { id: string; slug: string; name: string; city: string | null; cover: string | null; rating: number; reviews: number; verified: boolean; minPriceMinor: number; categories: string[] };
/** Published businesses, best reviewed first. Rating and price show only when real reviews / services exist. */
export async function featuredBusinesses(n = 4): Promise<{ items: Featured[]; error: boolean }> {
  const { data, error } = await (await createClient()).from("business_listings")
    .select("id, slug, name, city_municipality, cover_image_url, logo_url, avg_rating, review_count, is_verified, min_price_minor, category_slugs")
    .eq("vertical", "beauty")   // HYGIEIA is the beauty vertical; other UNIFAI categories get their own surfaces
    .order("review_count", { ascending: false }).order("name").limit(n);
  if (error) return { items: [], error: true };
  return {
    error: false,
    items: (data ?? []).map((r) => ({ id: r.id, slug: r.slug, name: r.name, city: r.city_municipality, cover: r.cover_image_url ?? r.logo_url ?? null, rating: Number(r.avg_rating ?? 0), reviews: Number(r.review_count ?? 0),
      verified: !!r.is_verified, minPriceMinor: r.min_price_minor ?? 0, categories: r.category_slugs ?? [] })),
  };
}

/** Which of these posts the signed-in visitor has saved (empty for guests). */
export async function savedAmong(ids: string[]): Promise<{ signedIn: boolean; saved: Set<string> }> {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user || !ids.length) return { signedIn: !!u.user, saved: new Set() };
  const { data } = await supabase.from("inspiration_board_items").select("post_id").in("post_id", ids);
  return { signedIn: true, saved: new Set((data ?? []).map((r) => r.post_id as string)) };
}
