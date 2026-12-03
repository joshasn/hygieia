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

export type RulesInput = {
  instant_booking_enabled: boolean; bookings_paused: boolean; slot_interval_minutes: number; min_notice_minutes: number; max_advance_days: number;
  default_buffer_before_minutes: number; default_buffer_after_minutes: number; deposit_type: "none" | "fixed" | "percentage" | "full"; depositInput: number; hold_minutes: number;
  allow_customer_cancellation: boolean; cancellation_window_hours: number; early_cancel_refund: "full" | "none"; late_cancel_refund: "full" | "none";
  allow_customer_reschedule: boolean; reschedule_window_hours: number;
};
const int = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
/** Validated here for friendly errors; the table's check constraints and RLS (manage_business_settings) are the real guard. */
export async function saveBookingRules(businessId: string, r: RulesInput): Promise<R> {
  if (![10, 15, 20, 30, 60].includes(r.slot_interval_minutes)) return { error: "Choose a slot spacing." };
  if (!int(r.min_notice_minutes, 0, 60 * 24 * 30) || !int(r.max_advance_days, 1, 730) || !int(r.default_buffer_before_minutes, 0, 240) || !int(r.default_buffer_after_minutes, 0, 240)
    || !int(r.hold_minutes, 5, 60) || !int(r.cancellation_window_hours, 0, 720) || !int(r.reschedule_window_hours, 0, 720)) return { error: "One of the values is out of range." };
  let dep = 0;
  if (r.deposit_type === "fixed") { dep = Math.round(r.depositInput * 100); if (!(dep > 0)) return { error: "Enter a deposit amount in PHP." }; }
  if (r.deposit_type === "percentage") { dep = r.depositInput; if (!int(dep, 1, 100)) return { error: "Deposit percentage must be 1–100." }; }
  const { deposit_type, depositInput, ...rest } = r; void depositInput;
  const supabase = await createClient();
  const { data, error } = await supabase.from("booking_settings").update({ ...rest, deposit_type, deposit_value: dep }).eq("business_id", businessId).select("business_id").maybeSingle();
  if (error) return { error: msg(error.message.includes("check") ? "One of the values is out of range." : error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function addBlockedDate(businessId: string, startISO: string, endISO: string, reason: string, staffId: string | null): Promise<R> {
  if (!(new Date(endISO) > new Date(startISO))) return { error: "The end must be after the start." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("blocked_dates").insert({ business_id: businessId, starts_at: startISO, ends_at: endISO, reason: reason.trim() || null, staff_id: staffId }).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function removeBlockedDate(businessId: string, id: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("blocked_dates").delete().eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}
export async function postAnnouncement(businessId: string, title: string, body: string): Promise<R & { sent?: number }> {
  if (!title.trim() || !body.trim()) return { error: "Enter a title and a message." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("post_announcement", { p_business: businessId, p_title: title.trim(), p_body: body.trim() });
  return error ? { error: msg(error.message) } : { sent: Number(data ?? 0) };
}

/** A professional edits their OWN profile; the staff_profiles policy only allows the linked person (or a manager) to write it. */
export async function saveStaffProfile(businessId: string, staffId: string, bio: string, specialties: string): Promise<R> {
  if (bio.length > 1000) return { error: "The bio can be up to 1000 characters." };
  const list = [...new Set(specialties.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 12);
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff_profiles").upsert({ staff_id: staffId, bio: bio.trim() || null, specialties: list }).select("staff_id").maybeSingle();
  if (error) return { error: msg(error.message) };
  return data ? done(businessId) : { error: NOT_ALLOWED };
}

export type Place = { lat: number; lng: number; label: string };
export type Address = { formatted: string; street: string; barangay: string; city: string; province: string; region: string };
const inPH = (lat: number, lng: number) => lat >= 4 && lat <= 22 && lng >= 116 && lng <= 128;
const UA = { "User-Agent": "hygieia-business-workspace", "Accept-Language": "en" };

/** Address search through OpenStreetMap Nominatim, called from the server only when the owner presses search. No API key is stored anywhere. */
export async function searchPlaces(query: string): Promise<{ places: Place[]; error?: string }> {
  const q = query.trim().slice(0, 200);
  if (!q) return { places: [] };
  try {
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.search = new URLSearchParams({ q: /philippines/i.test(q) ? q : `${q}, Philippines`, format: "jsonv2", countrycodes: "ph", limit: "5" }).toString();
    const r = await fetch(u, { headers: UA, cache: "no-store" });
    if (!r.ok) return { places: [], error: "Address search is unavailable right now. Click the map to place the pin instead." };
    const hits = (await r.json()) as { lat: string; lon: string; display_name: string }[];
    return { places: hits.map((h) => ({ lat: Number(h.lat), lng: Number(h.lon), label: h.display_name })).filter((p) => inPH(p.lat, p.lng)) };
  } catch { return { places: [], error: "Address search is unavailable right now. Click the map to place the pin instead." }; }
}
export async function reverseGeocode(lat: number, lng: number): Promise<Address | null> {
  if (!inPH(lat, lng)) return null;
  try {
    const u = new URL("https://nominatim.openstreetmap.org/reverse");
    u.search = new URLSearchParams({ lat: String(lat), lon: String(lng), format: "jsonv2", addressdetails: "1", zoom: "18" }).toString();
    const r = await fetch(u, { headers: UA, cache: "no-store" });
    if (!r.ok) return null;
    const d = (await r.json()) as { display_name?: string; address?: Record<string, string> };
    const a = d.address ?? {};
    return { formatted: d.display_name ?? "", street: [a.house_number, a.road].filter(Boolean).join(" "), barangay: a.suburb || a.neighbourhood || a.quarter || a.village || "", city: a.city || a.town || a.municipality || a.county || "", province: a.state_district || a.province || "", region: a.state || a.region || "" };
  } catch { return null; }
}
export type LocationInput = { lat: number | null; lng: number | null; address: Address; visibility: "exact" | "approximate" | "after_booking" | "hidden"; homeBased: boolean | null };
/** The database function enforces permission, the Philippines bounds, and the owner-only home-address rules. */
export async function saveLocation(businessId: string, v: LocationInput): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_business_location", { p_business: businessId, p_lat: v.lat, p_lng: v.lng, p_formatted: v.address.formatted, p_street: v.address.street, p_barangay: v.address.barangay,
    p_city: v.address.city, p_province: v.address.province, p_region: v.address.region, p_visibility: v.visibility, p_home_based: v.homeBased });
  if (error) return { error: msg(error.message) };
  return done(businessId);
}
