import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import { DEFAULT_FILTERS, fetchNearby, type Filters } from "./discovery";
import { browsePosts } from "./inspiration-browse";
import { HOME_CATEGORIES, stylesFor } from "../config/home";
import { addRecent, buildSuggestions, parseQuery, type Suggestion } from "./search-core";
export * from "./search-core";

// ─── recent searches: per signed-in account on this phone, or a shared guest list ───
const rkey = (uid: string | null) => `recent-searches:${uid ?? "guest"}`;
export async function loadRecentSearches(uid: string | null): Promise<string[]> { try { const s = await AsyncStorage.getItem(rkey(uid)); return s ? (JSON.parse(s) as string[]) : []; } catch { return []; } }
export async function rememberSearch(uid: string | null, q: string): Promise<string[]> {
  const next = addRecent(await loadRecentSearches(uid), q); try { await AsyncStorage.setItem(rkey(uid), JSON.stringify(next)); } catch { /* best effort */ } return next;
}
export async function clearRecentSearches(uid: string | null) { try { await AsyncStorage.removeItem(rkey(uid)); } catch { /* best effort */ } }

// ─── live suggestions: real service, business and professional names, plus categories and styles ───
const esc = (t: string) => t.replace(/[%_,()]/g, " ").trim();
const memo = new Map<string, Promise<Suggestion[]>>();   // the same text is never fetched twice in a session
export function fetchSuggestions(q: string): Promise<Suggestion[]> {
  const t = esc(q).toLowerCase(); if (t.length < 2) return Promise.resolve([]);
  const hit = memo.get(t); if (hit) return hit;
  const p = (async () => {
    const [svc, biz, pro] = await Promise.all([
      supabase.from("services").select("name").eq("is_active", true).ilike("name", `%${t}%`).limit(20),
      supabase.from("businesses").select("name").eq("is_published", true).eq("vertical", "beauty").ilike("name", `%${t}%`).limit(6),
      supabase.from("staff_members").select("display_name, business:businesses!inner(name, is_published)").eq("is_active", true).is("removed_at", null).ilike("display_name", `%${t}%`).limit(6),
    ]);
    const pool: Suggestion[] = [
      ...HOME_CATEGORIES.map((c) => ({ kind: "category" as const, label: c.name, query: c.name })),
      ...HOME_CATEGORIES.flatMap((c) => stylesFor(c.slug).map((s) => ({ kind: "style" as const, label: `${s.label} ${c.name.toLowerCase()}`, query: `${s.label} ${c.name.toLowerCase()}` }))),
      ...((svc.data ?? []) as { name: string }[]).map((r) => ({ kind: "service" as const, label: r.name, query: r.name })),
      ...((biz.data ?? []) as { name: string }[]).map((r) => ({ kind: "business" as const, label: r.name, query: r.name })),
      ...((pro.data ?? []) as unknown as { display_name: string; business: { name: string; is_published: boolean } | { name: string; is_published: boolean }[] }[])
        .filter((r) => (Array.isArray(r.business) ? r.business[0] : r.business)?.is_published)
        .map((r) => ({ kind: "professional" as const, label: r.display_name, query: r.display_name, hint: (Array.isArray(r.business) ? r.business[0] : r.business)?.name })),
    ];
    return buildSuggestions(q, pool);
  })();
  memo.set(t, p); p.catch(() => memo.delete(t)); return p;
}

// ─── results ───
export type SearchFilters = { category: string | null; price: Filters["price"]; minRating: number; avail: Filters["avail"]; center: Filters["center"]; radiusKm: number | null };
export const NO_FILTERS: SearchFilters = { category: null, price: "any", minRating: 0, avail: "any", center: null, radiusKm: null };
export const filterCount = (f: SearchFilters) => (f.category ? 1 : 0) + (f.price !== "any" ? 1 : 0) + (f.minRating > 0 ? 1 : 0) + (f.avail !== "any" ? 1 : 0);

export type ServiceHit = { id: string; name: string; priceMinor: number; minutes: number; businessName: string; businessSlug: string; city: string | null };
export type ProHit = { id: string; name: string; businessName: string; businessSlug: string };

type Biz = { name: string; slug: string; city_municipality?: string | null };
type SvcRow = { id: string; name: string; price_minor: number; duration_minutes: number; business: Biz | Biz[] };
type StaffRow = { id: string; display_name: string; business: Biz | Biz[] };
export async function searchBusinesses(q: string, f: SearchFilters) {
  const pq = parseQuery(q); const category = f.category ?? pq.category ?? undefined;
  const r = await fetchNearby({ ...DEFAULT_FILTERS, q: pq.text, category, price: f.price, minRating: f.minRating, avail: f.avail, center: f.center, radiusKm: f.radiusKm, sort: f.center ? "distance" : "rating" }, { limit: 10 });
  if (r.error === "sign_in_required") throw new Error("Sign in to search businesses.");
  return r.items;
}
/** Active services of published businesses whose name matches. Prices are the businesses' own; nothing is estimated. */
export async function searchServices(q: string): Promise<ServiceHit[]> {
  const { text } = parseQuery(q); const t = esc(text); if (t.length < 2) return [];
  const { data, error } = await supabase.from("services").select("id, name, price_minor, duration_minutes, business:businesses!inner(name, slug, city_municipality, is_published)")
    .eq("is_active", true).eq("business.is_published", true).ilike("name", `%${t}%`).order("price_minor").limit(8);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as SvcRow[]).map((r) => { const b = Array.isArray(r.business) ? r.business[0] : r.business; return { id: r.id, name: r.name, priceMinor: r.price_minor, minutes: r.duration_minutes, businessName: b.name, businessSlug: b.slug, city: b.city_municipality ?? null }; });
}
export async function searchProfessionals(q: string): Promise<ProHit[]> {
  const { text } = parseQuery(q); const t = esc(text); if (t.length < 2) return [];
  const { data, error } = await supabase.from("staff_members").select("id, display_name, business:businesses!inner(name, slug, is_published)")
    .eq("is_active", true).is("removed_at", null).eq("business.is_published", true).ilike("display_name", `%${t}%`).limit(6);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as StaffRow[]).map((r) => { const b = Array.isArray(r.business) ? r.business[0] : r.business; return { id: r.id, name: r.display_name, businessName: b.name, businessSlug: b.slug }; });
}
export const searchLooks = (q: string, category: string | null) => { const pq = parseQuery(q); return browsePosts({ q: pq.text || undefined, category: category ?? pq.category, limit: 10 }); };
