import { supabase } from "./supabase";
import { tagList, type Platform } from "./inspiration";

/** A team member's own portfolio work, and approvers' review of it. The database decides who may do what (RLS, guard trigger, RPCs). */
export type MyPost = { id: string; image_url: string; title: string | null; description: string | null; tags: string[]; status: string; platform_category_id: string | null; linked_service_id: string | null; rights_confirmed_at: string | null; saves: number; review: { action: string; note: string | null } | null };
export type Pending = { id: string; image_url: string; title: string | null; description: string | null; artist: string | null; category: string | null; service: string | null };
type R = { error?: string };
const NOT_ALLOWED = "You don't have permission to do that.";
const clean = (m: string) => (m === "forbidden" ? NOT_ALLOWED : m.replace(/^.*?:\s*/, ""));

export async function fetchMine(businessId: string, uid: string): Promise<{ posts: MyPost[]; platform: Platform[]; services: { id: string; name: string }[] }> {
  const [posts, plat, svc, saves, notes] = await Promise.all([
    supabase.from("inspiration_media").select("id, image_url, title, description, tags, status, platform_category_id, linked_service_id, rights_confirmed_at").eq("business_id", businessId).eq("staff_user_id", uid).order("created_at", { ascending: false }),
    supabase.from("inspiration_categories").select("id, name, parent_id").is("business_id", null).eq("is_active", true).order("sort_order"),
    supabase.from("services").select("id, name").eq("business_id", businessId).eq("is_active", true).order("name"),
    supabase.rpc("my_post_saves", { p_business: businessId }),
    supabase.from("inspiration_reviews").select("post_id, action, note, created_at").eq("business_id", businessId).in("action", ["changes_requested", "rejected", "approved"]).order("created_at", { ascending: false }),
  ]);
  const saveBy = new Map(((saves.data ?? []) as { post_id: string; saves: number }[]).map((s) => [s.post_id, Number(s.saves)]));
  const last = new Map<string, { action: string; note: string | null }>();
  for (const n of (notes.data ?? []) as { post_id: string; action: string; note: string | null }[]) if (!last.has(n.post_id)) last.set(n.post_id, n);
  return {
    posts: ((posts.data ?? []) as Omit<MyPost, "saves" | "review">[]).map((p) => ({ ...p, saves: saveBy.get(p.id) ?? 0, review: last.get(p.id) ?? null })),
    platform: (plat.data ?? []) as Platform[], services: (svc.data ?? []) as { id: string; name: string }[],
  };
}
export async function saveMine(businessId: string, id: string, v: { title: string; description: string; categoryId: string; serviceId: string; tags: string; rights: boolean }): Promise<R> {
  const row: Record<string, unknown> = { title: v.title.trim() || null, description: v.description.trim() || null, platform_category_id: v.categoryId || null, linked_service_id: v.serviceId || null, tags: tagList(v.tags) };
  if (v.rights) row.rights_confirmed_at = new Date().toISOString();
  const { data, error } = await supabase.from("inspiration_media").update(row).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  return data ? {} : { error: NOT_ALLOWED };
}
export async function submitMine(id: string): Promise<R> { const { error } = await supabase.rpc("submit_post", { p_post: id, p_note: null }); return error ? { error: clean(error.message) } : {}; }
export async function withdrawMine(businessId: string, id: string): Promise<R> {
  const { data, error } = await supabase.from("inspiration_media").update({ status: "draft" }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) }; return data ? {} : { error: NOT_ALLOWED };
}
export async function deleteMine(businessId: string, post: { id: string; image_url: string }): Promise<R> {
  const { data, error } = await supabase.from("inspiration_media").delete().eq("id", post.id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  if (!data) return { error: "Only drafts and work needing changes can be deleted." };
  const i = post.image_url.indexOf("/business-media/"); const path = i >= 0 ? decodeURIComponent(post.image_url.slice(i + 16).split("?")[0]) : "";
  if (path.startsWith(`${businessId}/`)) await supabase.storage.from("business-media").remove([path]);
  return {};
}

const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/webp": { ext: "webp", magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
};
const guess = (uri: string, mime?: string | null) => (mime && TYPES[mime] ? mime : /\.png$/i.test(uri) ? "image/png" : /\.webp$/i.test(uri) ? "image/webp" : "image/jpeg");
export async function uploadMine(businessId: string, uid: string, file: { uri: string; mimeType?: string | null }): Promise<R> {
  const type = guess(file.uri, file.mimeType), t = TYPES[type];
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await (await fetch(file.uri)).arrayBuffer()); } catch { return { error: "We couldn't read that image." }; }
  if (bytes.length > 5 * 1024 * 1024) return { error: "Images must be 5 MB or smaller." };
  if (!t.magic(bytes)) return { error: "Only JPG, PNG or WebP images are allowed." };
  const path = `${businessId}/inspiration/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${t.ext}`;
  const up = await supabase.storage.from("business-media").upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) return { error: "The image couldn't be uploaded. Please try again." };
  const url = supabase.storage.from("business-media").getPublicUrl(path).data.publicUrl;
  const ins = await supabase.from("inspiration_media").insert({ business_id: businessId, staff_user_id: uid, image_url: url }).select("id").maybeSingle();
  if (ins.error || !ins.data) { await supabase.storage.from("business-media").remove([path]); return { error: ins.error ? clean(ins.error.message) : NOT_ALLOWED }; }
  return {};
}

// ───────── approvers ─────────
export async function fetchPending(businessId: string): Promise<Pending[]> {
  const [p, staff, plat, svc] = await Promise.all([
    supabase.from("inspiration_media").select("id, image_url, title, description, staff_user_id, platform_category_id, linked_service_id").eq("business_id", businessId).eq("status", "pending_review").order("updated_at"),
    supabase.from("staff_members").select("user_id, display_name").eq("business_id", businessId).not("user_id", "is", null),
    supabase.from("inspiration_categories").select("id, name").is("business_id", null),
    supabase.from("services").select("id, name").eq("business_id", businessId),
  ]);
  const n = (rows: unknown, k: string, v: string) => new Map(((rows ?? []) as Record<string, string>[]).map((r) => [r[k], r[v]]));
  const names = n(staff.data, "user_id", "display_name"), cats = n(plat.data, "id", "name"), svcs = n(svc.data, "id", "name");
  return ((p.data ?? []) as { id: string; image_url: string; title: string | null; description: string | null; staff_user_id: string | null; platform_category_id: string | null; linked_service_id: string | null }[]).map((m) => ({
    id: m.id, image_url: m.image_url, title: m.title, description: m.description,
    artist: m.staff_user_id ? names.get(m.staff_user_id) ?? null : null, category: m.platform_category_id ? cats.get(m.platform_category_id) ?? null : null, service: m.linked_service_id ? svcs.get(m.linked_service_id) ?? null : null }));
}
export async function reviewMine(id: string, decision: "approve" | "reject" | "request_changes", note: string): Promise<R> {
  const { error } = await supabase.rpc("review_post", { p_post: id, p_decision: decision, p_note: note.trim() || null });
  return error ? { error: clean(error.message) } : {};
}
