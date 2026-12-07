import { supabase } from "./supabase";
import { fetchMyStyle, saveMyStyle, MY_STYLE_CATEGORIES } from "./mystyle";
import { mergeLook } from "./history-core";
import type { SavedPreferences } from "./preferences";
export * from "./history-core";

const msg = (m: string) => m.replace(/^.*?:\s*/, "");

/** The customer's own review of this appointment, if they left one. */
export async function fetchMyReview(appointmentId: string): Promise<{ rating: number; body: string | null } | null> {
  const { data } = await supabase.from("reviews").select("rating, body").eq("appointment_id", appointmentId).maybeSingle();
  return (data as { rating: number; body: string | null } | null) ?? null;
}
/** Only completed appointments of your own can be reviewed; the database enforces it. */
export async function submitReview(appointmentId: string, rating: number, body: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("submit_review", { p_appointment: appointmentId, p_rating: rating, p_body: body.trim() || null });
  return error ? { ok: false, error: msg(error.message) } : { ok: true };
}
/** Adds a finished look's styles and details to My Style (nothing is removed). Only for categories My Style supports. */
export async function saveLookToMyStyle(category: string, prefs: SavedPreferences | null): Promise<{ ok: boolean; error?: string }> {
  if (!(MY_STYLE_CATEGORIES as readonly string[]).includes(category)) return { ok: false, error: "My Style doesn't cover this kind of service yet." };
  return saveMyStyle(mergeLook(await fetchMyStyle(), category, prefs));
}
