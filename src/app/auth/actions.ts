"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { normalizePHMobile } from "@/config/locale";
import { SITE } from "@/config/site";

export type FormState = { error?: string; success?: string } | undefined;

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Only allow same-site relative redirects (prevents open redirects). */
function safeNext(next: string): string {
  return next.startsWith("/") && !next.startsWith("//") ? next : "/account";
}

async function origin() {
  const h = await headers();
  return h.get("origin") ?? SITE.url;
}

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: str(fd, "email"), password: String(fd.get("password") ?? "") });
  if (error) {
    return { error: error.message === "Email not confirmed" ? "Please verify your email first — check your inbox." : "Incorrect email or password." };
  }
  redirect(safeNext(str(fd, "next")));
}

export async function register(_: FormState, fd: FormData): Promise<FormState> {
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "Passwords do not match." };
  const phoneRaw = str(fd, "phone");
  const phone = phoneRaw ? normalizePHMobile(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: "Enter a valid Philippine mobile number (e.g. 0917 123 4567)." };

  const supabase = await createClient();
  const email = str(fd, "email");
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { full_name: str(fd, "full_name"), phone }, emailRedirectTo: `${await origin()}/auth/callback?next=/account` },
  });
  if (error) return { error: error.message };
  // With email confirmation turned off Supabase returns a session straight away.
  if (data.session) redirect("/account");
  redirect(`/verify-email?email=${encodeURIComponent(email)}`);
}

export async function forgotPassword(_: FormState, fd: FormData): Promise<FormState> {
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(str(fd, "email"), { redirectTo: `${await origin()}/auth/callback?next=/reset-password` });
  // Same response whether or not the email exists (no account enumeration).
  return { success: "If an account exists for that email, a reset link is on its way." };
}

export async function resetPassword(_: FormState, fd: FormData): Promise<FormState> {
  const password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "Passwords do not match." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  redirect("/account");
}

export async function resendVerification(_: FormState, fd: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email: str(fd, "email"), options: { emailRedirectTo: `${await origin()}/auth/callback?next=/account` } });
  return error ? { error: error.message } : { success: "Verification email sent." };
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export async function createWorkspace(_: FormState, fd: FormData): Promise<FormState> {
  const name = str(fd, "name");
  const slug = str(fd, "slug").toLowerCase();
  if (name.length < 2) return { error: "Enter your business name." };
  if (!SLUG.test(slug)) return { error: "Web address can only use lowercase letters, numbers and hyphens." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business_workspace", { p_name: name, p_slug: slug });
  if (error) return { error: error.code === "23505" ? "That web address is taken." : "Could not create workspace." };
  redirect(`/business/${slug}`);
}
