import { supabase } from "./supabase";
import { fetchListings, type Listing } from "./data";
import type { LatLng } from "./location";

export type PriceBand = "any" | "low" | "mid" | "high";
export type Avail = "any" | "today" | "week";
export type SortKey = "distance" | "name" | "rating" | "price_asc" | "price_desc";
export const PRICE_BANDS: Record<PriceBand, { label: string; min: number | null; max: number | null }> = {
  any: { label: "Any price", min: null, max: null }, low: { label: "Under ₱500", min: null, max: 49999 },
  mid: { label: "₱500 to ₱1,500", min: 50000, max: 150000 }, high: { label: "Over ₱1,500", min: 150001, max: null },
};
export const RADII = [1, 3, 5, 10, 25] as const;

/** One filter set shared by List View and Map View. */
export type Filters = {
  q: string; category?: string; price: PriceBand; minRating: number; openNow: boolean; avail: Avail;
  center: (LatLng & { label: string; source: "gps" | "manual" }) | null; radiusKm: number | null; sort: SortKey;
};
export const DEFAULT_FILTERS: Filters = { q: "", price: "any", minRating: 0, openNow: false, avail: "any", center: null, radiusKm: null, sort: "name" };
export const activeFilterCount = (f: Filters) => (f.category ? 1 : 0) + (f.price !== "any" ? 1 : 0) + (f.minRating > 0 ? 1 : 0) + (f.openNow ? 1 : 0) + (f.avail !== "any" ? 1 : 0) + (f.radiusKm ? 1 : 0);

export type NearbyItem = Listing & { logoUrl: string | null; pin: LatLng | null; distanceKm: number | null; openNow: boolean; opens: string | null; closes: string | null; visibility: string };
export type Bounds = { minLat: number; minLng: number; maxLat: number; maxLng: number };

export type NearbyResult = { items: NearbyItem[]; total: number; error?: "sign_in_required" | "unavailable" | "not_migrated"; message?: string };

export async function fetchNearby(f: Filters, opts: { bounds?: Bounds; requirePin?: boolean; limit?: number; offset?: number } = {}): Promise<NearbyResult> {
  const band = PRICE_BANDS[f.price];
  const { data, error } = await supabase.rpc("nearby_businesses", {
    p_q: f.q.trim() || null, p_category: f.category ?? null, p_min_price: band.min, p_max_price: band.max, p_min_rating: f.minRating > 0 ? f.minRating : null,
    p_open_now: f.openNow, p_available_days: f.avail === "today" ? 1 : f.avail === "week" ? 7 : 0,
    p_center_lat: f.center?.lat ?? null, p_center_lng: f.center?.lng ?? null, p_radius_km: f.center && f.radiusKm ? f.radiusKm : null,
    p_min_lat: opts.bounds?.minLat ?? null, p_min_lng: opts.bounds?.minLng ?? null, p_max_lat: opts.bounds?.maxLat ?? null, p_max_lng: opts.bounds?.maxLng ?? null,
    p_require_pin: !!opts.requirePin, p_sort: f.sort === "distance" && !f.center ? "name" : f.sort, p_limit: opts.limit ?? 20, p_offset: opts.offset ?? 0,
  });
  if (error) {
    if (/sign_in_required/.test(error.message)) return { items: [], total: 0, error: "sign_in_required" };
    if (error.code === "PGRST202" || error.code === "42883") return legacy(f);
    return { items: [], total: 0, error: "unavailable", message: error.message };
  }
  const rows = (data ?? []) as any[];
  return {
    total: rows[0] ? Number(rows[0].total_count) : 0,
    items: rows.map((r) => ({
      id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, city: r.city_municipality, barangay: r.barangay, categorySlugs: r.category_slugs ?? [], minPriceMinor: r.min_price_minor ?? 0,
      rating: Number(r.avg_rating ?? 0), reviewCount: Number(r.review_count ?? 0), verified: !!r.is_verified, coverUrl: r.cover_image_url, sample: false,
      logoUrl: r.logo_url, pin: r.pin_lat != null ? { lat: r.pin_lat, lng: r.pin_lng } : null, distanceKm: r.distance_km, openNow: !!r.open_now, opens: r.today_opens, closes: r.today_closes, visibility: r.location_visibility,
    })),
  };
}

/** Before the map migration is applied: the old listing query, filtered by name and category only. */
async function legacy(f: Filters): Promise<NearbyResult> {
  const r = await fetchListings();
  const t = f.q.trim().toLowerCase();
  const items = r.items.filter((b) => (!t || [b.name, b.city ?? "", b.tagline ?? ""].some((x) => x.toLowerCase().includes(t))) && (!f.category || b.categorySlugs.includes(f.category)))
    .map((b) => ({ ...b, logoUrl: null, pin: null, distanceKm: null, openNow: false, opens: null, closes: null, visibility: "hidden" }));
  return { items, total: items.length, error: "not_migrated" };
}

/** Public location for a business profile (respects the owner's privacy choice). */
export async function fetchPublicLocation(slug: string) {
  const { data } = await supabase.rpc("business_public_location", { p_slug: slug });
  const r = (data as any[] | null)?.[0];
  return r ? { lat: r.lat as number | null, lng: r.lng as number | null, visibility: r.visibility as string, label: r.label as string | null, address: r.address as string | null } : null;
}
