import { createClient } from "@/utils/supabase/server";
import type { CategoryId } from "@/lib/onboarding/types";

/** Public discovery reads for the UNIFAI marketplace. Everything comes from published businesses through RLS-protected tables and the `business_listings` view. */
export type Listing = {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; city: string | null; barangay: string | null;
  cover: string | null; logo: string | null; vertical: CategoryId; minPrice: number; rating: number; reviews: number;
};
const COLS = "id, slug, name, tagline, description, city_municipality, barangay, cover_image_url, logo_url, vertical, min_price_minor, avg_rating, review_count";
type Row = { id: string; slug: string; name: string; tagline: string | null; description: string | null; city_municipality: string | null; barangay: string | null; cover_image_url: string | null; logo_url: string | null; vertical: CategoryId; min_price_minor: number | null; avg_rating: number | null; review_count: number | null };
const toListing = (r: Row): Listing => ({ id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, description: r.description, city: r.city_municipality, barangay: r.barangay, cover: r.cover_image_url, logo: r.logo_url, vertical: r.vertical, minPrice: Number(r.min_price_minor ?? 0), rating: Number(r.avg_rating ?? 0), reviews: Number(r.review_count ?? 0) });

export async function listings(vertical?: CategoryId): Promise<{ items: Listing[]; error: boolean }> {
  const sb = await createClient();
  let q = sb.from("business_listings").select(COLS).order("name");
  if (vertical) q = q.eq("vertical", vertical);
  const { data, error } = await q;
  return { items: ((data ?? []) as Row[]).map(toListing), error: !!error };
}

export type Money = { id: string; kind: "menu" | "product" | "service"; name: string; description: string | null; price: number | null; meta: string[]; unavailable?: boolean; image?: string | null };
export type Hours = { weekday: number; opens: string | null; closes: string | null; closed: boolean }[];

export async function businessDetail(slug: string) {
  const sb = await createClient();
  const { data } = await sb.from("business_listings").select(COLS).eq("slug", slug).maybeSingle();
  if (!data) return null;
  const biz = toListing(data as Row);
  const [hours, items] = await Promise.all([
    sb.from("business_hours").select("weekday, opens, closes, is_closed").eq("business_id", biz.id).order("weekday"),
    offerings(biz),
  ]);
  const h: Hours = (hours.data ?? []).map((x) => ({ weekday: x.weekday, opens: x.opens, closes: x.closes, closed: x.is_closed }));
  return { biz, hours: h, items };
}

async function offerings(b: Listing): Promise<Money[]> {
  const sb = await createClient();
  if (b.vertical === "food") {
    const { data } = await sb.from("menu_items").select("id, name, description, price_minor, prep_minutes, is_available, image_url").eq("business_id", b.id).order("sort_order");
    return (data ?? []).map((m) => ({ id: m.id, kind: "menu" as const, name: m.name, description: m.description, price: m.price_minor / 100, meta: m.prep_minutes ? [`${m.prep_minutes} min prep`] : [], unavailable: !m.is_available, image: m.image_url }));
  }
  if (b.vertical === "shopping") {
    const { data } = await sb.from("products").select("id, name, description, price_minor, quantity, pickup_available, is_active, image_url").eq("business_id", b.id).eq("is_active", true).order("name");
    return (data ?? []).map((p) => ({ id: p.id, kind: "product" as const, name: p.name, description: p.description, price: p.price_minor / 100, meta: [p.quantity > 0 ? `${p.quantity} in stock` : "Out of stock", p.pickup_available ? "Pickup" : ""].filter(Boolean), unavailable: p.quantity === 0, image: p.image_url }));
  }
  const { data } = await sb.from("services").select("id, name, description, price_minor, duration_minutes, pricing_mode").eq("business_id", b.id).eq("is_active", true).order("name");
  return (data ?? []).map((s) => ({ id: s.id, kind: "service" as const, name: s.name, description: s.description, price: s.pricing_mode === "quote" ? null : s.price_minor / 100, meta: [`${s.duration_minutes} min`] }));
}

export const peso = (n: number) => `₱${n.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
