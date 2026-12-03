import { supabase } from "./supabase";

export type InspCategory = { id: string; name: string };
export type InspMedia = { id: string; image_url: string; caption: string | null; tags: string[]; is_published: boolean; status: string; title: string | null; description: string | null; platform_category_id: string | null; linked_service_id: string | null; rights_confirmed_at: string | null };
export type Platform = { id: string; name: string; parent_id: string | null };
export type InspStyle = { id: string; name: string; description: string | null; category_id: string | null; tags: string[]; is_published: boolean; serviceIds: string[]; media: InspMedia[] };
export type InspData = { categories: InspCategory[]; styles: InspStyle[]; services: { id: string; name: string }[]; platform: Platform[] };

const clean = (m: string) => m.replace(/^.*?:\s*/, "");
const NOT_ALLOWED = "You don't have permission to do that.";
export const tagList = (s: string) => [...new Set(s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);

/** Everything comes from the same tables the web workspace uses. Row-level security (manage_portfolio) decides who may change them. */
export async function fetchInspiration(businessId: string): Promise<InspData> {
  const [cats, styles, media, links, svc, plat] = await Promise.all([
    supabase.from("inspiration_categories").select("id, name").eq("business_id", businessId).order("sort_order"),
    supabase.from("inspiration_styles").select("id, name, description, category_id, tags, is_published").eq("business_id", businessId).order("created_at"),
    supabase.from("inspiration_media").select("id, style_id, image_url, caption, tags, is_published, status, title, description, platform_category_id, linked_service_id, rights_confirmed_at").eq("business_id", businessId).order("created_at"),
    supabase.from("inspiration_style_services").select("style_id, service_id"),
    supabase.from("services").select("id, name").eq("business_id", businessId).eq("is_active", true).order("name"),
    supabase.from("inspiration_categories").select("id, name, parent_id").is("business_id", null).eq("is_active", true).order("sort_order"),
  ]);
  const byStyle = new Map<string, InspMedia[]>(), svcByStyle = new Map<string, string[]>();
  for (const m of (media.data ?? []) as (InspMedia & { style_id: string | null })[]) if (m.style_id) byStyle.set(m.style_id, [...(byStyle.get(m.style_id) ?? []), m]);
  for (const l of (links.data ?? []) as { style_id: string; service_id: string }[]) svcByStyle.set(l.style_id, [...(svcByStyle.get(l.style_id) ?? []), l.service_id]);
  return {
    categories: (cats.data ?? []) as InspCategory[], services: (svc.data ?? []) as { id: string; name: string }[], platform: (plat.data ?? []) as Platform[],
    styles: ((styles.data ?? []) as Omit<InspStyle, "media" | "serviceIds">[]).map((s) => ({ ...s, media: byStyle.get(s.id) ?? [], serviceIds: svcByStyle.get(s.id) ?? [] })),
  };
}

type R = { error?: string };
export async function addCategory(businessId: string, name: string): Promise<R> {
  if (!name.trim()) return { error: "Enter a category name." };
  const { data, error } = await supabase.from("inspiration_categories").insert({ business_id: businessId, name: name.trim() }).select("id").maybeSingle();
  return error ? { error: clean(error.message) } : data ? {} : { error: NOT_ALLOWED };
}
export async function deleteCategory(businessId: string, id: string): Promise<R> {
  const { data, error } = await supabase.from("inspiration_categories").delete().eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  return error ? { error: clean(error.message) } : data ? {} : { error: NOT_ALLOWED };
}
export async function saveStyle(businessId: string, styleId: string | null, v: { name: string; description: string; categoryId: string; tags: string; serviceIds: string[] }): Promise<R> {
  if (!v.name.trim()) return { error: "Enter a style name." };
  const row = { name: v.name.trim(), description: v.description.trim() || null, category_id: v.categoryId || null, tags: tagList(v.tags) };
  const q = styleId
    ? supabase.from("inspiration_styles").update(row).eq("id", styleId).eq("business_id", businessId).select("id").maybeSingle()
    : supabase.from("inspiration_styles").insert({ ...row, business_id: businessId }).select("id").maybeSingle();
  const { data, error } = await q;
  if (error) return { error: clean(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  await supabase.from("inspiration_style_services").delete().eq("style_id", data.id);
  if (v.serviceIds.length) {
    const r = await supabase.from("inspiration_style_services").insert(v.serviceIds.map((service_id) => ({ style_id: data.id, service_id })));
    if (r.error) return { error: clean(r.error.message) };
  }
  return {};
}
export async function setStylePublished(businessId: string, id: string, on: boolean): Promise<R> {
  const { data, error } = await supabase.from("inspiration_styles").update({ is_published: on }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  return error ? { error: clean(error.message) } : data ? {} : { error: NOT_ALLOWED };
}
const pathOf = (url: string, businessId: string) => { const i = url.indexOf("/business-media/"); const p = i >= 0 ? decodeURIComponent(url.slice(i + "/business-media/".length).split("?")[0]) : ""; return p.startsWith(`${businessId}/`) ? p : null; };
export async function deleteStyle(businessId: string, style: InspStyle): Promise<R> {
  const { data, error } = await supabase.from("inspiration_styles").delete().eq("id", style.id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  const paths = style.media.map((m) => pathOf(m.image_url, businessId)).filter(Boolean) as string[];
  if (paths.length) await supabase.storage.from("business-media").remove(paths);
  return {};
}
export async function setMediaPublished(businessId: string, id: string, on: boolean): Promise<R> {
  const { data, error } = await supabase.from("inspiration_media").update({ is_published: on }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  return error ? { error: clean(error.message) } : data ? {} : { error: NOT_ALLOWED };
}
export async function deleteMedia(businessId: string, m: InspMedia): Promise<R> {
  const { data, error } = await supabase.from("inspiration_media").delete().eq("id", m.id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  const p = pathOf(m.image_url, businessId);
  if (p) await supabase.storage.from("business-media").remove([p]);
  return {};
}

const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/webp": { ext: "webp", magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
};
const MAX = 5 * 1024 * 1024;
const guess = (uri: string, mime?: string | null) => (mime && TYPES[mime] ? mime : /\.png$/i.test(uri) ? "image/png" : /\.webp$/i.test(uri) ? "image/webp" : "image/jpeg");

/** Same checks as the web upload: JPG/PNG/WebP only (declared type AND file signature), 5 MB max, stored under this business's folder. Images start as drafts. */
export async function uploadInspirationImage(businessId: string, style: { id: string; category_id: string | null }, file: { uri: string; mimeType?: string | null }, caption: string, tags: string): Promise<R> {
  const type = guess(file.uri, file.mimeType), t = TYPES[type];
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await (await fetch(file.uri)).arrayBuffer()); } catch { return { error: "We couldn't read that image." }; }
  if (bytes.length > MAX) return { error: "Images must be 5 MB or smaller." };
  if (!t.magic(bytes)) return { error: "Only JPG, PNG or WebP images are allowed." };
  const path = `${businessId}/inspiration/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${t.ext}`;
  const up = await supabase.storage.from("business-media").upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) return { error: "The image couldn't be uploaded. Please try again." };
  const url = supabase.storage.from("business-media").getPublicUrl(path).data.publicUrl;
  const ins = await supabase.from("inspiration_media").insert({ business_id: businessId, style_id: style.id, category_id: style.category_id, image_url: url, caption: caption.trim() || null, tags: tagList(tags) }).select("id").maybeSingle();
  if (ins.error || !ins.data) { await supabase.storage.from("business-media").remove([path]); return { error: ins.error ? clean(ins.error.message) : NOT_ALLOWED }; }
  return {};
}

export type PostDetails = { title: string; description: string; categoryId: string; serviceId: string; tags: string; rights: boolean };
/** Publishing is refused by the database without a title, a category and a rights/consent confirmation. */
export async function savePostDetails(businessId: string, id: string, v: PostDetails): Promise<R> {
  const row: Record<string, unknown> = { title: v.title.trim() || null, description: v.description.trim() || null, platform_category_id: v.categoryId || null, linked_service_id: v.serviceId || null, tags: tagList(v.tags) };
  if (v.rights) row.rights_confirmed_at = new Date().toISOString();
  const { data, error } = await supabase.from("inspiration_media").update(row).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  return data ? {} : { error: NOT_ALLOWED };
}
export async function setPostStatus(businessId: string, id: string, status: "draft" | "published" | "archived"): Promise<R> {
  const { data, error } = await supabase.from("inspiration_media").update({ status }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: clean(error.message) };
  return data ? {} : { error: NOT_ALLOWED };
}
