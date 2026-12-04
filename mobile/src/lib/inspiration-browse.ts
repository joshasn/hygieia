import { supabase } from "./supabase";

/** Customer-facing Inspiration discovery. Every row is a PUBLISHED portfolio post of a PUBLISHED business (enforced by RLS + the RPC). */
export type Topic = { id: string; name: string; slug: string; parent_id: string | null; sort_order: number };
export type Post = {
  id: string; image_url: string; media_type: "image" | "video"; title: string | null; caption: string | null; description: string | null; tags: string[]; published_at: string | null;
  business_id: string; business_slug: string; business_name: string; business_city: string | null; business_verified: boolean;
  category_slug: string | null; category_name: string | null; parent_category_name: string | null; style_name: string | null;
  service_id: string | null; service_name: string | null; service_price_minor: number | null; service_duration_minutes: number | null;
  staff_name: string | null; source: "business_portfolio";
  /** Only set by "near me" searches: whole kilometres, rounded up. Business coordinates are never sent to the app. */
  distance_km?: number | null;
};
export const PAGE_SIZE = 24;

export async function fetchTopics(): Promise<Topic[]> {
  const { data, error } = await supabase.from("inspiration_categories").select("id, name, slug, parent_id, sort_order").is("business_id", null).eq("is_active", true).order("sort_order");
  if (error) throw new Error(error.message);
  return (data ?? []) as Topic[];
}

export async function browsePosts(o: { q?: string; category?: string | null; business?: string; exclude?: string; offset?: number; limit?: number }): Promise<Post[]> {
  const { data, error } = await supabase.rpc("browse_inspiration", {
    p_q: o.q?.trim() || null, p_category: o.category ?? null, p_business: o.business ?? null, p_exclude: o.exclude ?? null,
    p_limit: o.limit ?? PAGE_SIZE, p_offset: o.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as Post[];
}

export async function fetchPost(id: string): Promise<Post | null> {
  const { data, error } = await supabase.rpc("browse_inspiration", { p_id: id, p_limit: 1 });
  if (error) throw new Error(error.message);
  return ((data ?? [])[0] as Post | undefined) ?? null;
}

export const pesos = (minor: number) => `₱${(minor / 100).toLocaleString("en-PH", { minimumFractionDigits: minor % 100 ? 2 : 0 })}`;

/** Visual search. Photos and text are embedded by the HYGIEIA AI service (OpenCLIP); results are published posts only, ranked by visual similarity. */
export type VisualPost = Post & { similarity: number };
const AI_URL = (process.env.EXPO_PUBLIC_AI_URL ?? "").replace(/\/$/, "");
export const visualSearchEnabled = AI_URL.length > 0;
/** The customer's position for one search. It is rounded here (about 1 km) and again in the database, and is never stored. */
export type NearMe = { lat: number; lng: number; radiusKm: number };
type Filters = { business?: string; staff?: string; category?: string | null; service?: string; limit?: number; near?: NearMe | null };
const coarse = (n: number) => Math.round(n * 100) / 100;
const nearFields = (n?: NearMe | null) => (n ? { lat: coarse(n.lat), lng: coarse(n.lng), radius_km: n.radiusKm } : {});

async function aiCall(path: string, init: RequestInit): Promise<VisualPost[]> {
  if (!AI_URL) throw new Error("Visual search isn't set up yet.");
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Please sign in to use visual search.");
  let res: Response;
  try { res = await fetch(`${AI_URL}${path}`, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${session.access_token}` } }); } catch { throw new Error("Visual search is unreachable. Check your connection and try again."); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error ?? "Visual search is temporarily unavailable.");
  return (j.results ?? []) as VisualPost[];
}
export const searchByText = (text: string, f: Filters = {}) =>
  aiCall("/search/text", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, business: f.business, staff: f.staff, category: f.category, service: f.service, limit: f.limit ?? 30, ...nearFields(f.near) }) });
/** The photo is sent only to be embedded; the service does not store it. */
export function searchByImage(file: { uri: string; mimeType?: string | null; fileName?: string | null }, f: Filters = {}) {
  const fd = new FormData();
  fd.append("file", { uri: file.uri, name: file.fileName ?? "query.jpg", type: file.mimeType ?? "image/jpeg" } as any);
  for (const [k, v] of Object.entries({ business: f.business, staff: f.staff, category: f.category, service: f.service, limit: f.limit ?? 30, ...nearFields(f.near) })) if (v != null && v !== "") fd.append(k, String(v));
  return aiCall("/search/image", { method: "POST", body: fd });
}

/** "More like this", ranked by the post's own stored embedding. Empty if the post has not been embedded yet. */
export async function similarPosts(id: string, limit = 12): Promise<VisualPost[]> {
  const { data, error } = await supabase.rpc("similar_inspiration", { p_post: id, p_limit: limit });
  if (error) throw new Error(error.message);
  return (data ?? []) as VisualPost[];
}

/** Booking references: a look the customer attached to a booking, shared with that business only. Written AFTER the booking exists, so a failed or conflicting booking never leaves one behind. */
export type BookingRef = {
  id: string; post_id: string | null; reference_id: string | null; image_url: string | null; title: string | null; business_name: string | null; business_slug: string | null;
  post_available: boolean | null; reference_path: string | null; reference_title: string | null; created_at: string; url?: string | null;
};
/** Best effort: returns the number attached (0 on any failure; the booking itself is never affected). */
export async function attachBookingReferences(appointmentId: string, posts: string[], references: string[]): Promise<number> {
  if (!posts.length && !references.length) return 0;
  const { data, error } = await supabase.rpc("attach_booking_references", { p_appointment: appointmentId, p_posts: posts, p_references: references });
  return error ? 0 : Number(data ?? 0);
}
export async function fetchBookingReferences(appointmentId: string): Promise<BookingRef[]> {
  const { data, error } = await supabase.rpc("get_booking_references", { p_appointment: appointmentId });
  if (error) return [];
  const rows = (data ?? []) as BookingRef[];
  const paths = rows.map((r) => r.reference_path).filter((p): p is string => !!p);
  const s = paths.length ? await supabase.storage.from("customer-references").createSignedUrls(paths, 3600) : { data: [] as { path: string | null; signedUrl: string }[] };
  const m = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl]));
  return rows.map((r) => ({ ...r, url: r.reference_path ? m.get(r.reference_path) ?? null : r.image_url }));
}
export async function detachBookingReference(id: string): Promise<boolean> {
  const { error } = await supabase.rpc("detach_booking_reference", { p_id: id });
  return !error;
}
