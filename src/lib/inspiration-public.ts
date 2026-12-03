import { createClient } from "@/utils/supabase/server";

/** Public Inspiration reads. Every row is a PUBLISHED portfolio post of a PUBLISHED business (enforced by the database functions). */
export type Topic = { id: string; name: string; slug: string; parent_id: string | null };
export type Post = {
  id: string; image_url: string; media_type: "image" | "video"; title: string | null; caption: string | null; description: string | null; tags: string[]; published_at: string | null;
  business_id: string; business_slug: string; business_name: string; business_city: string | null; business_verified: boolean;
  category_slug: string | null; category_name: string | null; parent_category_name: string | null; style_name: string | null;
  service_id: string | null; service_name: string | null; service_price_minor: number | null; service_duration_minutes: number | null; staff_name: string | null;
};
export const PAGE_SIZE = 24;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchTopics(): Promise<Topic[]> {
  const { data } = await (await createClient()).from("inspiration_categories").select("id, name, slug, parent_id").is("business_id", null).eq("is_active", true).order("sort_order");
  return (data ?? []) as Topic[];
}

export async function browse(o: { q?: string; category?: string; business?: string; exclude?: string; offset?: number; limit?: number }): Promise<Post[]> {
  const { data } = await (await createClient()).rpc("browse_inspiration", {
    p_q: o.q?.trim() || null, p_category: o.category || null, p_business: o.business ?? null, p_exclude: o.exclude ?? null,
    p_limit: o.limit ?? PAGE_SIZE, p_offset: o.offset ?? 0,
  });
  return (data ?? []) as Post[];
}

export async function fetchPost(id: string): Promise<Post | null> {
  if (!UUID.test(id)) return null;
  const { data } = await (await createClient()).rpc("browse_inspiration", { p_id: id, p_limit: 1 });
  return ((data ?? [])[0] as Post | undefined) ?? null;
}

/** Ranked by the post's stored OpenCLIP vector; empty until the post has been embedded. */
export async function similarByLook(id: string, limit = 30): Promise<Post[]> {
  const { data } = await (await createClient()).rpc("similar_inspiration", { p_post: id, p_limit: limit });
  return (data ?? []) as Post[];
}

export const pesos = (minor: number) => `₱${(minor / 100).toLocaleString("en-PH", { minimumFractionDigits: minor % 100 ? 2 : 0 })}`;
