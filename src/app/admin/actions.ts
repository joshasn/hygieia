"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export async function adminLogin(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: String(formData.get("email") ?? "").trim(), password: String(formData.get("password") ?? "") });
  if (error) redirect("/admin/login?error=1");
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) { await supabase.auth.signOut(); redirect("/admin/login?denied=1"); }
  redirect("/admin/applications");
}

export async function adminLogout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

/** One entry point for every decision; the database function enforces who may do what and in which state. */
export async function decide(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const action = String(formData.get("action") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const business = String(formData.get("business_id") ?? "");
  const supabase = await createClient();

  let error: { message: string } | null = null;
  switch (action) {
    case "start_review": ({ error } = await supabase.rpc("admin_start_review", { p_id: id })); break;
    case "approve": ({ error } = await supabase.rpc("admin_approve_application", { p_id: id })); break;
    case "reject": ({ error } = await supabase.rpc("admin_reject_application", { p_id: id, p_reason: reason })); break;
    case "request_info": ({ error } = await supabase.rpc("admin_request_info", { p_id: id, p_message: reason })); break;
    case "suspend": ({ error } = await supabase.rpc("admin_suspend_business", { p_business: business, p_reason: reason })); break;
    case "reinstate": ({ error } = await supabase.rpc("admin_reinstate_business", { p_business: business })); break;
    default: error = { message: "Unknown action" };
  }
  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${id}`);
  const q = error ? `?error=${encodeURIComponent(error.message)}` : "?done=1";
  redirect(`/admin/applications/${id}${q}`);
}

/** Take down / dismiss / restore a reported portfolio post. The database function re-checks admin rights and records the action. */
export async function moderatePost(formData: FormData) {
  const post = String(formData.get("post") ?? "");
  const action = String(formData.get("action") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const supabase = await createClient();
  const { error } = await supabase.rpc("moderate_post", { p_post: post, p_action: action, p_note: note || null });
  revalidatePath("/admin/reports");
  redirect(error ? `/admin/reports?error=${encodeURIComponent(error.message)}` : "/admin/reports?done=1");
}
