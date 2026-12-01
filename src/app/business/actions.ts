"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export type State = { error?: string } | undefined;

export async function businessLogin(_: State, fd: FormData): Promise<State> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: String(fd.get("email") ?? "").trim(), password: String(fd.get("password") ?? "") });
  if (error) return { error: error.message === "Email not confirmed" ? "Please verify your email first — check your inbox." : "Incorrect email or password." };
  redirect("/business");
}

export async function businessLogout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/business/login");
}

/** Status changes go through the same database functions the mobile app uses; the database re-checks permissions. */
export async function markAppointment(businessId: string, id: string, action: "arrived" | "in_progress" | "completed" | "no_show"): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_appointment", { p_id: id, p_action: action });
  if (error) return { error: error.message.replace(/^.*?:\s*/, "") };
  revalidatePath(`/business/${businessId}`, "layout");
  return {};
}
export async function cancelAppointment(businessId: string, id: string, reason: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_booking", { p_id: id, p_reason: reason || null });
  if (error) return { error: error.message.replace(/^.*?:\s*/, "") };
  revalidatePath(`/business/${businessId}`, "layout");
  return {};
}

type R = { error?: string };
const clean = (m: string) => m.replace(/^.*?:\s*/, "");
async function rpc(businessId: string, fn: string, args: Record<string, unknown>): Promise<R & { data?: unknown }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: clean(error.message) };
  revalidatePath(`/business/${businessId}`, "layout");
  return { data };
}
/** Everything below goes through the same database functions as the mobile app (double-booking and permission checks live there). */
export const rescheduleAppointment = async (b: string, id: string, newStartISO: string, staffId: string | null): Promise<R> => rpc(b, "reschedule_booking", { p_id: id, p_new_start: newStartISO, p_new_staff: staffId });
export const reassignAppointment = async (b: string, id: string, staffId: string): Promise<R> => rpc(b, "reassign_appointment", { p_id: id, p_new_staff: staffId });
export const reviewTimeOff = async (b: string, id: string, approve: boolean, note: string): Promise<R> => rpc(b, "review_time_off", { p_id: id, p_approve: approve, p_note: note || null });
export const revokeInvitation = async (b: string, id: string): Promise<R> => rpc(b, "revoke_invitation", { p_id: id });
export const setMemberAccess = async (b: string, userId: string, role: "manager" | "staff", permissions: string[]): Promise<R> => rpc(b, "set_member_access", { p_business: b, p_user: userId, p_role: role, p_permissions: permissions });
export const inviteStaff = async (b: string, a: { name: string; email: string; phone: string; role: "manager" | "staff"; permissions: string[]; professional: boolean }): Promise<R> =>
  rpc(b, "invite_staff_member", { p_business: b, p_name: a.name, p_email: a.email, p_phone: a.phone || null, p_role: a.role, p_permissions: a.permissions, p_service_ids: [], p_is_professional: a.professional });
export async function removalPreview(b: string, staffId: string): Promise<R & { preview?: unknown }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_removal_preview", { p_business: b, p_staff: staffId });
  return error ? { error: clean(error.message) } : { preview: data };
}
export type PlanItem = { appointment_id: string; action: "reassign" | "cancel"; to_staff?: string };
export const removeStaff = async (b: string, staffId: string, mode: "finalize" | "deactivate_keep", plan: PlanItem[], reason: string): Promise<R> =>
  rpc(b, "remove_staff_member", { p_business: b, p_staff: staffId, p_mode: mode, p_plan: plan, p_reason: reason.trim() || null });
