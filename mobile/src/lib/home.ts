import AsyncStorage from "@react-native-async-storage/async-storage";
import { businessCategoryFor, personalizeOrder, topCategories } from "../config/home";
import { supabase } from "./supabase";
import { fetchFavoriteBusinesses } from "./data";
import { DEFAULT_FILTERS, fetchNearby, type NearbyItem } from "./discovery";
import { PAGE_SIZE, browsePosts, similarPosts, type Post } from "./inspiration-browse";
import type { Place } from "./location";
import { fetchMyStyle } from "./mystyle";

// ─── small in-memory cache (stale-while-revalidate for the Home screen) ───
const store = new Map<string, { at: number; data: unknown }>();
const TTL = 2 * 60 * 1000;
/** Returns fresh cached data when there is any; otherwise fetches. `peek` lets a screen paint stale data instantly while it refreshes. */
export async function cached<T>(key: string, fn: () => Promise<T>, force = false): Promise<T> {
  const hit = store.get(key);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.data as T;
  const data = await fn(); store.set(key, { at: Date.now(), data }); return data;
}
export const peek = <T,>(key: string) => store.get(key)?.data as T | undefined;
export const clearHomeCache = () => store.clear();

// ─── inspiration ───
export const trendingKey = (category: string | null, term: string | null, offset: number) => `trend:${category ?? ""}:${term ?? ""}:${offset}`;
/** Published posts of published businesses only (the RPC and RLS enforce this). A style filter is a text match on the post's own style, tags, title and service. */
export const fetchTrending = (category: string | null, term: string | null, offset = 0, force = false) =>
  cached(trendingKey(category, term, offset), () => browsePosts({ category, q: term ?? undefined, offset, limit: PAGE_SIZE }), force);

/** One real published image per category, for the shortcut cards. null = no published work yet (the card shows a tonal block, never a stock photo). */
export const fetchCategoryCover = (slug: string) => cached(`cover:${slug}`, async () => (await browsePosts({ category: slug, limit: 1 }))[0]?.image_url ?? null);

// ─── professionals ───
export type Pro = NearbyItem & { services: string[] };
export async function withServices(items: NearbyItem[]): Promise<Pro[]> {
  if (!items.length) return [];
  const { data } = await supabase.from("services").select("business_id, name, price_minor").in("business_id", items.map((i) => i.id)).eq("is_active", true).order("price_minor");
  const by = new Map<string, string[]>();
  for (const r of (data ?? []) as { business_id: string; name: string }[]) by.set(r.business_id, [...(by.get(r.business_id) ?? []), r.name]);
  return items.map((i) => ({ ...i, services: (by.get(i.id) ?? []).slice(0, 3) }));
}
/** Recommended: top-rated published businesses, with the customer's own categories first. Ratings and prices come only from real reviews and services. */
export const fetchRecommended = (preferred: string[], center: Place | null, force = false) =>
  cached(`rec:${preferred.join(",")}:${center?.label ?? ""}`, async () => {
    const r = await fetchNearby({ ...DEFAULT_FILTERS, sort: center ? "distance" : "rating", center: center ? { ...center, source: "manual" } : null, radiusKm: center ? 25 : null }, { limit: 16 });
    return withServices(personalizeOrder(r.items, preferred).slice(0, 10));
  }, force);
/** Popular near the chosen place. Distances are the ones the database computed; nothing is assumed when no place is chosen. */
export const fetchPopularNear = (center: Place & { source: "gps" | "manual" }, force = false) =>
  cached(`near:${center.label}:${center.lat.toFixed(2)},${center.lng.toFixed(2)}`, async () => {
    const r = await fetchNearby({ ...DEFAULT_FILTERS, sort: "distance", center, radiusKm: 25 }, { limit: 10 });
    return withServices(r.items);
  }, force);

/** Professionals for an inspiration post: businesses whose published work looks like it (when embeddings exist), then others in the same category that actually offer a matching service. */
export async function findProsForLook(post: Post): Promise<{ pros: Pro[]; byLook: boolean }> {
  const cat = businessCategoryFor(post.category_slug);
  const visual = await similarPosts(post.id, 40).catch(() => []);
  const ids = [...new Set([post.business_id, ...visual.map((v) => v.business_id)])];
  const r = await fetchNearby({ ...DEFAULT_FILTERS, sort: "rating", category: cat ?? undefined }, { limit: 24 });
  const rank = (b: NearbyItem) => { const i = ids.indexOf(b.id); return i === -1 ? 999 : i; };
  const items = [...r.items].sort((a, b) => rank(a) - rank(b) || b.rating - a.rating);
  // Only keep businesses that either published similar work or offer a service in the post's category (the list is already category-filtered when the category is known).
  const kept = cat ? items : items.filter((b) => ids.includes(b.id));
  return { pros: await withServices(kept.slice(0, 8)), byLook: visual.length > 0 };
}

// ─── location (only a manually chosen area is remembered; GPS is used in memory for the session) ───
const LOC = "home-location";
export type HomePlace = Place & { source: "gps" | "manual" };
export async function loadPlace(): Promise<HomePlace | null> { try { const s = await AsyncStorage.getItem(LOC); return s ? (JSON.parse(s) as HomePlace) : null; } catch { return null; } }
export async function savePlace(p: HomePlace | null) { try { if (p && p.source === "manual") await AsyncStorage.setItem(LOC, JSON.stringify(p)); else await AsyncStorage.removeItem(LOC); } catch { /* best effort */ } }

// ─── personalization ───
const RECENT = "recent-posts";
export type Recent = { id: string; image_url: string; title: string | null; category_slug: string | null };
export async function loadRecent(): Promise<Recent[]> { try { const s = await AsyncStorage.getItem(RECENT); return s ? (JSON.parse(s) as Recent[]) : []; } catch { return []; } }
export async function clearRecent() { try { await AsyncStorage.removeItem(RECENT); } catch { /* best effort */ } }
export async function pushRecent(p: Post) {
  try {
    const cur = (await loadRecent()).filter((r) => r.id !== p.id);
    await AsyncStorage.setItem(RECENT, JSON.stringify([{ id: p.id, image_url: p.image_url, title: p.title, category_slug: p.category_slug }, ...cur].slice(0, 12)));
  } catch { /* best effort */ }
}
/** Categories this customer leans towards: their favourite businesses and the looks they opened recently. Empty for guests with no history. */
export async function preferredCategories(userId: string | null): Promise<string[]> {
  const slugs: string[] = [];
  for (const r of await loadRecent()) { const b = businessCategoryFor(r.category_slug); if (b) slugs.push(b); }
  if (userId) {
    // What the customer chose in My Style counts most, and only while they allow it.
    const mine = await fetchMyStyle().catch(() => null);
    if (mine?.use_for_personalization) for (const k of mine.categories) slugs.push(k, k, k);
    const favs = await fetchFavoriteBusinesses(userId).catch(() => []);
    if (favs.length) {
      const { data } = await supabase.from("business_listings").select("category_slugs").in("id", favs.map((f) => f.id));
      for (const r of (data ?? []) as { category_slugs: string[] | null }[]) slugs.push(...(r.category_slugs ?? []));
    }
  }
  return topCategories(slugs, 3);
}
export async function unreadCount(userId: string): Promise<number> {
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
  return count ?? 0;
}
