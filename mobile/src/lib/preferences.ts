import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import { type BizOption, type Draft, type Expectation, emptyDraft, draftHasContent, cleanOptions } from "./preferences-core";
export * from "./preferences-core";

// Draft survives leaving the booking screen (for example to AI Studio) and coming back.
const dkey = (biz: string, svc: string) => `pref-draft:${biz}:${svc}`;
export async function loadDraft(biz: string, svc: string): Promise<Draft | null> {
  try { const s = await AsyncStorage.getItem(dkey(biz, svc)); return s ? { ...emptyDraft(), ...JSON.parse(s) } : null; } catch { return null; }
}
export async function saveDraft(biz: string, svc: string, d: Draft) {
  try { if (draftHasContent(d)) await AsyncStorage.setItem(dkey(biz, svc), JSON.stringify(d)); else await AsyncStorage.removeItem(dkey(biz, svc)); } catch { /* best effort */ }
}
export async function clearDraft(biz: string, svc: string) { try { await AsyncStorage.removeItem(dkey(biz, svc)); } catch { /* best effort */ } }

/** Where the customer was in the booking flow, so a trip to AI Studio and back doesn't lose their service, professional, day or time. Expires after 3 hours. */
export type Flow = { serviceId: string; staffId: string | null; date: string; slotStart: string | null; at: number };
const fkey = (biz: string) => `book-flow:${biz}`;
export async function saveFlow(biz: string, fl: Omit<Flow, "at">) { try { await AsyncStorage.setItem(fkey(biz), JSON.stringify({ ...fl, at: Date.now() })); } catch { /* best effort */ } }
export async function loadFlow(biz: string): Promise<Flow | null> {
  try { const s = await AsyncStorage.getItem(fkey(biz)); const v = s ? (JSON.parse(s) as Flow) : null; return v && Date.now() - v.at < 3 * 3600000 ? v : null; } catch { return null; }
}
export async function clearFlow(biz: string) { try { await AsyncStorage.removeItem(fkey(biz)); } catch { /* best effort */ } }

export type SavedPreferences = {
  appointment_id: string; category: string; styles: string[]; options: Draft["options"]; expectation: Expectation | null; notes: string | null;
  reviewed_at: string | null; reviewed_by_name: string | null; updated_at: string; image_count: number;
};
const msg = (m: string) => m.replace(/^.*?:\s*/, "");

export async function fetchPreferences(appointmentId: string): Promise<SavedPreferences | null> {
  const { data, error } = await supabase.rpc("get_appointment_preferences", { p_appointment: appointmentId });
  if (error) return null;
  return ((data ?? []) as SavedPreferences[])[0] ?? null;
}
export async function savePreferences(appointmentId: string, d: Pick<Draft, "styles" | "options" | "expectation" | "notes">): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("save_appointment_preferences", {
    p_appointment: appointmentId, p_styles: d.styles, p_options: cleanOptions(d.options), p_expectation: d.expectation, p_notes: d.notes.trim() || null });
  return error ? { ok: false, error: msg(error.message) } : { ok: true };
}
export async function markReviewed(appointmentId: string, reviewed: boolean): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("mark_preferences_reviewed", { p_appointment: appointmentId, p_reviewed: reviewed });
  return error ? { ok: false, error: msg(error.message) } : { ok: true };
}

/** The category (slug) of a service, and what the business has switched off or narrowed for it. */
export async function fetchServiceCategory(serviceId: string): Promise<string> {
  const { data } = await supabase.from("services").select("business_categories(slug)").eq("id", serviceId).maybeSingle();
  const c = (data as { business_categories?: { slug: string } | { slug: string }[] | null } | null)?.business_categories;
  return (Array.isArray(c) ? c[0]?.slug : c?.slug) ?? "other";
}
export async function fetchBizOptions(businessId: string, category: string): Promise<BizOption[]> {
  const { data } = await supabase.from("business_preference_options").select("field_key, enabled, choices").eq("business_id", businessId).eq("category", category);
  return (data ?? []) as BizOption[];
}
export async function setBizOption(businessId: string, category: string, field: string, enabled: boolean, choices: string[]): Promise<string | null> {
  const { error } = await supabase.rpc("set_preference_option", { p_business: businessId, p_category: category, p_field: field, p_enabled: enabled, p_choices: choices });
  return error ? msg(error.message) : null;
}
