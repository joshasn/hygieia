import { supabase } from "./supabase";

/**
 * HYGIEIA AI Studio client. Generation always goes through our server (src/app/api/studio/generate): the provider key never exists in this app.
 * Everything here reads or writes only the signed-in customer's own rows (enforced by RLS and by the database functions).
 */
export const NAIL_OPTIONS = {
  shapes: ["almond", "square", "squoval", "oval", "coffin", "stiletto", "round"],
  lengths: ["short", "medium", "long"],
  styles: ["minimalist", "french tips", "chrome", "cat-eye", "glitter", "floral", "luxury", "abstract", "seasonal", "3D art"],
  occasions: ["everyday", "wedding", "vacation", "party", "formal event", "work", "holiday", "other"],
  maintenance: ["low", "medium", "high"],
  colors: ["nude pink", "milky white", "black", "red", "burgundy", "sage green", "baby blue", "lilac", "gold", "silver chrome"],
} as const;
export const REFINE_IDEAS = ["Make it more natural", "Use darker colors", "Make the artwork more minimal", "Add chrome details", "Make it more suitable for a wedding", "Change the shape to almond", "Make the design shorter"];

export type Preferences = { shape?: string; length?: string; colors?: string[]; style?: string; occasion?: string; aesthetic?: string; maintenance?: string; budget?: string; avoid?: string };
export type Generation = {
  id: string; session_id: string; parent_generation_id: string | null; generation_type: "create" | "refine"; category: string; title: string | null;
  input_description: string | null; preferences: Preferences; reference_id: string | null; output_path: string | null;
  status: "pending" | "processing" | "completed" | "failed"; error_code: string | null; error_message: string | null; created_at: string; completed_at: string | null;
  url?: string | null;
};
export type Usage = { tier: string; monthly_limit: number; monthly_used: number; daily_limit: number; daily_used: number; resets_at: string; enabled: boolean; consent_version: number; consented: boolean };
export type StudioCategory = { slug: string; name: string; is_active: boolean };

const API = () => (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");
const GEN_COLUMNS = "id, session_id, parent_generation_id, generation_type, category, title, input_description, preferences, reference_id, output_path, status, error_code, error_message, created_at, completed_at";
export const newKey = () => `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const fail = (e: { message: string }): never => { throw new Error(e.message); };

/** True only when the server really has a provider key and service access. Unknown/offline counts as unavailable (we never pretend). */
export async function studioAvailable(): Promise<boolean> {
  if (!API()) return false;
  try { const r = await fetch(`${API()}/api/studio/status`); return r.ok && !!(await r.json()).available; } catch { return false; }
}
export async function fetchUsage(): Promise<Usage | null> {
  const { data, error } = await supabase.rpc("studio_usage"); if (error) return null;
  return ((data ?? [])[0] as Usage | undefined) ?? null;
}
export async function fetchCategories(): Promise<StudioCategory[]> {
  const { data } = await supabase.from("ai_studio_categories").select("slug, name, is_active").order("sort_order");
  return (data ?? []) as StudioCategory[];
}
export async function acceptConsent() { const { error } = await supabase.rpc("studio_accept_consent"); if (error) fail(error); }

export type GenerateInput =
  | { type: "create"; description: string; preferences: Preferences; referenceId?: string | null; sessionId?: string | null; key?: string }
  | { type: "refine"; parentId: string; instruction: string; preferences?: Preferences; referenceId?: string | null; key?: string };
export class StudioApiError extends Error { constructor(public code: string, message: string) { super(message); } }

/** Starts one generation and waits for the server. Throws StudioApiError with a customer-safe message; nothing is returned unless a real image was stored. */
export async function generate(input: GenerateInput, signal?: AbortSignal): Promise<{ generationId: string; sessionId: string }> {
  if (!API()) throw new StudioApiError("studio_not_configured", "AI Studio isn't available yet.");
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new StudioApiError("unauthorized", "Sign in to use AI Studio.");
  const body = input.type === "create"
    ? { category: "nails", type: "create", description: input.description, preferences: input.preferences, reference_id: input.referenceId ?? null, session_id: input.sessionId ?? null, idempotency_key: input.key ?? newKey() }
    : { category: "nails", type: "refine", parent_id: input.parentId, instruction: input.instruction, preferences: input.preferences ?? {}, reference_id: input.referenceId ?? null, idempotency_key: input.key ?? newKey() };
  let res: Response;
  try { res = await fetch(`${API()}/api/studio/generate`, { method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body) }); }
  catch (e: any) { if (e?.name === "AbortError") throw new StudioApiError("cancelled", "Cancelled."); throw new StudioApiError("network", "We couldn't reach AI Studio. Check your connection and try again."); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new StudioApiError(j.error ?? "error", j.message ?? "Something went wrong. Please try again.");
  if (j.status !== "completed") throw new StudioApiError("in_progress", "That design is still being created. Check your history in a moment.");
  return { generationId: j.generation_id, sessionId: j.session_id };
}

async function withUrls(rows: Generation[]): Promise<Generation[]> {
  const paths = rows.map((r) => r.output_path).filter((p): p is string => !!p);
  const s = paths.length ? await supabase.storage.from("ai-studio").createSignedUrls(paths, 3600) : { data: [] as { path: string | null; signedUrl: string }[] };
  const m = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl]));
  return rows.map((r) => ({ ...r, url: r.output_path ? m.get(r.output_path) ?? null : null }));
}
export async function listGenerations(limit = 60): Promise<Generation[]> {
  const { data, error } = await supabase.from("ai_studio_generations").select(GEN_COLUMNS).order("created_at", { ascending: false }).limit(limit); if (error) fail(error);
  return withUrls((data ?? []) as Generation[]);
}
export async function getGeneration(id: string): Promise<Generation | null> {
  const { data, error } = await supabase.from("ai_studio_generations").select(GEN_COLUMNS).eq("id", id).maybeSingle(); if (error) fail(error);
  return data ? (await withUrls([data as Generation]))[0] : null;
}
/** Every version of one design session, oldest first (the original, then each refinement and regeneration). */
export async function sessionVersions(sessionId: string): Promise<Generation[]> {
  const { data, error } = await supabase.from("ai_studio_generations").select(GEN_COLUMNS).eq("session_id", sessionId).order("created_at"); if (error) fail(error);
  return withUrls((data ?? []) as Generation[]);
}

export async function savedIds(): Promise<Set<string>> {
  const { data } = await supabase.from("ai_studio_saved_designs").select("generation_id").limit(1000);
  return new Set((data ?? []).map((r: any) => r.generation_id as string));
}
export async function setSaved(generationId: string, saved: boolean, title?: string | null) {
  const { error } = saved ? await supabase.from("ai_studio_saved_designs").insert({ generation_id: generationId, title: title ?? null }) : await supabase.from("ai_studio_saved_designs").delete().eq("generation_id", generationId);
  if (error && !/duplicate/i.test(error.message)) fail(error);
}

/** Deletes the design row (database) and then its private image file. Boards, saved list and any booking share go with it. */
export async function deleteGeneration(id: string) {
  const { data, error } = await supabase.rpc("studio_delete_generation", { p_id: id }); if (error) fail(error);
  const paths = (data ?? []) as string[]; if (paths.length) await supabase.storage.from("ai-studio").remove(paths);
}
export async function deleteSession(id: string) {
  const { data, error } = await supabase.rpc("studio_delete_session", { p_id: id }); if (error) fail(error);
  const paths = (data ?? []) as string[]; if (paths.length) await supabase.storage.from("ai-studio").remove(paths);
}
/** Share one design with the business on an existing booking. The customer must have confirmed in the UI first. */
export async function shareWithBooking(appointmentId: string, generationId: string) {
  const { error } = await supabase.rpc("attach_booking_design", { p_appointment: appointmentId, p_generation: generationId }); if (error) fail(error);
}
export const summarize = (p: Preferences) => [p.length, p.shape, p.style, p.colors?.join(", "), p.occasion].filter(Boolean).join(" · ");
