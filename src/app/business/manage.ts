"use server";

import { revalidatePath } from "next/cache";
import { normalizePHMobile } from "@/config/locale";
import { createClient } from "@/utils/supabase/server";

type R = { error?: string };
const done = (b: string): R => { revalidatePath(`/business/${b}`, "layout"); return {}; };
const msg = (m: string) => m.replace(/^.*?:\s*/, "");
const NOT_ALLOWED = "You don't have permission to do that.";

export type ServiceInput = { name: string; description: string; pricePHP: number; duration: number; bufferBefore: number | null; bufferAfter: number | null; staffIds: string[] };

/** Writes go straight to the tables: row-level security (manage_services) decides, and a zero-row result means "not allowed". */
export async function saveService(businessId: string, serviceId: string | null, s: ServiceInput): Promise<R> {
  const name = s.name.trim();
  if (!name) return { error: "Enter a service name." };
  if (!Number.isFinite(s.pricePHP) || s.pricePHP < 0) return { error: "Enter a valid price in PHP." };
  if (!Number.isInteger(s.duration) || s.duration < 5 || s.duration > 720) return { error: "Duration must be between 5 and 720 minutes." };
  for (const b of [s.bufferBefore, s.bufferAfter]) if (b !== null && (!Number.isInteger(b) || b < 0 || b > 240)) return { error: "Buffers must be between 0 and 240 minutes." };
  const row = { name, description: s.description.trim() || null, price_minor: Math.round(s.pricePHP * 100), duration_minutes: s.duration, buffer_before_minutes: s.bufferBefore, buffer_after_minutes: s.bufferAfter };
  const supabase = await createClient();
  const q = serviceId
    ? supabase.from("services").update(row).eq("id", serviceId).eq("business_id", businessId).select("id").maybeSingle()
    : supabase.from("services").insert({ ...row, business_id: businessId }).select("id").maybeSingle();
  const { data, error } = await q;
  if (error) return { error: msg(error.message) };
  if (!data) return { error: NOT_ALLOWED };
  // which professionals perform this service (none selected = every professional, as in the mobile app)
  await supabase.from("service_staff").delete().eq("service_id", data.id);
  if (s.staffIds.length) {
    const r = await supabase.from("service_staff").insert(s.staffIds.map((staff_id) => ({ service_id: data.id, staff_id })));
    if (r.error) return { error: msg(r.error.message) };
  }
  return done(businessId);
}
export async function setServiceActive(businessId: string, id: string, active: boolean): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("services").update({ is_active: active }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
/** Deletes an unused service; one that has bookings is switched off instead so booking history keeps its name. */
export async function removeService(businessId: string, id: string): Promise<R & { archived?: boolean }> {
  const supabase = await createClient();
  const used = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("service_id", id).eq("business_id", businessId);
  if (used.error) return { error: msg(used.error.message) };
  if ((used.count ?? 0) > 0) { const r = await setServiceActive(businessId, id, false); return r.error ? r : { archived: true }; }
  const { data, error } = await supabase.from("services").delete().eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? { ...done(businessId), archived: false } : { error: NOT_ALLOWED };
}

export type ProfileInput = { name: string; tagline: string; description: string; phone: string; email: string; region: string; province: string; city: string; barangay: string; isPublished: boolean };
export async function saveProfile(businessId: string, p: ProfileInput): Promise<R> {
  if (!p.name.trim()) return { error: "Enter the business name." };
  let phone: string | null = null;
  if (p.phone.trim()) { phone = normalizePHMobile(p.phone); if (!phone) return { error: "Enter a valid Philippine mobile number (e.g. 0917 123 4567)." }; }
  if (p.email.trim() && !/^\S+@\S+\.\S+$/.test(p.email.trim())) return { error: "Enter a valid email address." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("businesses").update({
    name: p.name.trim(), tagline: p.tagline.trim() || null, description: p.description.trim() || null, phone, email: p.email.trim() || null,
    region: p.region.trim() || null, province: p.province.trim() || null, city_municipality: p.city.trim() || null, barangay: p.barangay.trim() || null, is_published: p.isPublished,
  }).eq("id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
