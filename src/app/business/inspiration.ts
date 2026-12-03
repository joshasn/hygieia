"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";

type R = { error?: string };
const NOT_ALLOWED = "You don't have permission to do that.";
const msg = (m: string) => m.replace(/^.*?:\s*/, "");
const done = (b: string): R => { revalidatePath(`/business/${b}`, "layout"); return {}; };
const tagList = (s: string) => [...new Set(s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);

/** Every write is checked by row-level security (manage_portfolio). A zero-row result is reported as "not allowed". */
export async function addCategory(businessId: string, name: string): Promise<R> {
  if (!name.trim()) return { error: "Enter a category name." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_categories").insert({ business_id: businessId, name: name.trim() }).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function deleteCategory(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_categories").delete().eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function saveStyle(businessId: string, styleId: string | null, v: { name: string; description: string; categoryId: string; tags: string; serviceIds: string[] }): Promise<R> {
  if (!v.name.trim()) return { error: "Enter a style name." };
  const supabase = await createClient();
  const row = { name: v.name.trim(), description: v.description.trim() || null, category_id: v.categoryId || null, tags: tagList(v.tags) };
  const q = styleId
    ? supabase.from("inspiration_styles").update(row).eq("id", styleId).eq("business_id", businessId).select("id").maybeSingle()
    : supabase.from("inspiration_styles").insert({ ...row, business_id: businessId }).select("id").maybeSingle();
  const { data, error } = await q;
  if (error) return { error: msg(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  // Only services of THIS business can be linked (also enforced by the database policy).
  await supabase.from("inspiration_style_services").delete().eq("style_id", data.id);
  if (v.serviceIds.length) {
    const r = await supabase.from("inspiration_style_services").insert(v.serviceIds.map((service_id) => ({ style_id: data.id, service_id })));
    if (r.error) return { error: msg(r.error.message) };
  }
  return done(businessId);
}
export async function setStylePublished(businessId: string, id: string, on: boolean): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_styles").update({ is_published: on }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function deleteStyle(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const media = await supabase.from("inspiration_media").select("image_url").eq("style_id", id).eq("business_id", businessId);
  const { data, error } = await supabase.from("inspiration_styles").delete().eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  const paths = ((media.data ?? []) as { image_url: string }[]).map((m) => pathOf(m.image_url, businessId)).filter(Boolean) as string[];
  if (paths.length) await supabase.storage.from("business-media").remove(paths);
  return done(businessId);
}

const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/webp": { ext: "webp", magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
};
const MAX = 5 * 1024 * 1024;
const pathOf = (url: string, businessId: string) => { const i = url.indexOf("/business-media/"); const p = i >= 0 ? decodeURIComponent(url.slice(i + "/business-media/".length).split("?")[0]) : ""; return p.startsWith(`${businessId}/`) ? p : null; };

/** Validates type (declared AND file signature), size, and ownership before anything is stored under this business's folder. */
export async function uploadInspirationImage(businessId: string, fd: FormData): Promise<R> {
  const file = fd.get("file"), styleId = String(fd.get("styleId") ?? "");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image." };
  const t = TYPES[file.type];
  if (!t) return { error: "Only JPG, PNG or WebP images are allowed." };
  if (file.size > MAX) return { error: "Images must be 5 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!t.magic(bytes)) return { error: "That file isn't a valid image." };
  const supabase = await createClient();
  const own = await supabase.from("inspiration_styles").select("id, category_id").eq("id", styleId).eq("business_id", businessId).maybeSingle();
  if (!own.data) return { error: NOT_ALLOWED };
  const path = `${businessId}/inspiration/${crypto.randomUUID()}.${t.ext}`;
  const up = await supabase.storage.from("business-media").upload(path, bytes, { contentType: file.type, upsert: false });
  if (up.error) return { error: "The image couldn't be uploaded. Please try again." };
  const url = supabase.storage.from("business-media").getPublicUrl(path).data.publicUrl;
  const ins = await supabase.from("inspiration_media").insert({ business_id: businessId, style_id: styleId, category_id: own.data.category_id, image_url: url, caption: String(fd.get("caption") ?? "").trim() || null, tags: tagList(String(fd.get("tags") ?? "")) }).select("id").maybeSingle();
  if (ins.error || !ins.data) { await supabase.storage.from("business-media").remove([path]); return { error: ins.error ? msg(ins.error.message) : NOT_ALLOWED }; }
  return done(businessId);
}
export type PostDetails = { title: string; description: string; categoryId: string; serviceId: string; staffUserId: string; tags: string; rights: boolean };
/** Edits a post's public details. Rights confirmation is stamped by the database; publishing is refused there without a title, category and confirmation. */
export async function savePostDetails(businessId: string, id: string, v: PostDetails): Promise<R> {
  const supabase = await createClient();
  const row: Record<string, unknown> = {
    title: v.title.trim() || null, description: v.description.trim() || null, platform_category_id: v.categoryId || null,
    linked_service_id: v.serviceId || null, staff_user_id: v.staffUserId || null, tags: tagList(v.tags),
  };
  if (v.rights) row.rights_confirmed_at = new Date().toISOString();
  const { data, error } = await supabase.from("inspiration_media").update(row).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function setPostStatus(businessId: string, id: string, status: "draft" | "published" | "archived"): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_media").update({ status }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function setMediaPublished(businessId: string, id: string, on: boolean): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_media").update({ is_published: on }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function deleteMedia(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_media").delete().eq("id", id).eq("business_id", businessId).select("image_url").maybeSingle();
  if (error) return { error: msg(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  const p = pathOf(data.image_url, businessId);
  if (p) await supabase.storage.from("business-media").remove([p]);
  return done(businessId);
}

// ───────── staff submissions and approvals (database enforces who may do what) ─────────
export async function reviewPost(businessId: string, id: string, decision: "approve" | "reject" | "request_changes", note: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_post", { p_post: id, p_decision: decision, p_note: note.trim() || null });
  if (error) return { error: error.message === "forbidden" ? NOT_ALLOWED : msg(error.message) };
  return done(businessId);
}
export async function submitPost(businessId: string, id: string, note: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_post", { p_post: id, p_note: note.trim() || null });
  if (error) return { error: error.message === "forbidden" ? NOT_ALLOWED : msg(error.message) };
  return done(businessId);
}
export async function withdrawPost(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_media").update({ status: "draft" }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export type MyPostDetails = { title: string; description: string; categoryId: string; serviceId: string; tags: string; rights: boolean };
/** A team member editing their OWN work. The artist cannot be changed here, and the database refuses edits to anything submitted or published. */
export async function saveMyPost(businessId: string, id: string, v: MyPostDetails): Promise<R> {
  const supabase = await createClient();
  const row: Record<string, unknown> = { title: v.title.trim() || null, description: v.description.trim() || null, platform_category_id: v.categoryId || null, linked_service_id: v.serviceId || null, tags: tagList(v.tags) };
  if (v.rights) row.rights_confirmed_at = new Date().toISOString();
  const { data, error } = await supabase.from("inspiration_media").update(row).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function uploadMyPhoto(businessId: string, fd: FormData): Promise<R> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image." };
  const t = TYPES[file.type];
  if (!t) return { error: "Only JPG, PNG or WebP images are allowed." };
  if (file.size > MAX) return { error: "Images must be 5 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!t.magic(bytes)) return { error: "That file isn't a valid image." };
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { error: NOT_ALLOWED };
  const path = `${businessId}/inspiration/${crypto.randomUUID()}.${t.ext}`;
  const up = await supabase.storage.from("business-media").upload(path, bytes, { contentType: file.type, upsert: false });
  if (up.error) return { error: "The image couldn't be uploaded. Please try again." };
  const url = supabase.storage.from("business-media").getPublicUrl(path).data.publicUrl;
  const ins = await supabase.from("inspiration_media").insert({ business_id: businessId, staff_user_id: u.user.id, image_url: url, caption: String(fd.get("caption") ?? "").trim() || null }).select("id").maybeSingle();
  if (ins.error || !ins.data) { await supabase.storage.from("business-media").remove([path]); return { error: ins.error ? msg(ins.error.message) : NOT_ALLOWED }; }
  return done(businessId);
}
export async function deleteMyPost(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspiration_media").delete().eq("id", id).eq("business_id", businessId).select("image_url").maybeSingle();
  if (error) return { error: msg(error.message) };
  if (!data) return { error: "Only drafts and work needing changes can be deleted." };
  const p = pathOf(data.image_url, businessId);
  if (p) await supabase.storage.from("business-media").remove([p]);
  return done(businessId);
}
