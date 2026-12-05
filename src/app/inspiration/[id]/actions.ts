"use server";

import { redirect } from "next/navigation";
import { UUID } from "@/lib/inspiration-public";
import { createClient } from "@/utils/supabase/server";

const REASONS = ["not_the_business_work", "misleading", "inappropriate", "no_consent", "copyright", "other"];

/** The database function decides who may report what; this only validates shape and shows the outcome on the post page. */
export async function reportPostAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "");
  const details = String(formData.get("details") ?? "").slice(0, 500);
  if (!UUID.test(id)) redirect("/inspiration");
  if (!REASONS.includes(reason)) redirect(`/inspiration/${id}?report=choose#report`);
  const { error } = await (await createClient()).rpc("report_post", { p_post: id, p_reason: reason, p_details: details.trim() || null });
  if (error?.message.startsWith("Sign in")) redirect(`/login?next=${encodeURIComponent(`/inspiration/${id}`)}`);
  redirect(`/inspiration/${id}?report=${error ? "error" : "sent"}#report`);
}
