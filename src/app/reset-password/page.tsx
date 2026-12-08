"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useMemo, useState } from "react";
import { Wordmark } from "@/components/ui/Wordmark";

/**
 * Landing page for the password-reset email. Works for resets started from the mobile app (implicit flow: tokens arrive in
 * the URL hash and are picked up by supabase-js) and, best-effort, for `?code=` links. The new password is set client-side
 * with the recovery session, so no cookies or server action are needed.
 */
export default function ResetPassword() {
  const supabase = useMemo(
    () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: false, autoRefreshToken: false },
    }), []);
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => { if (alive && session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) setState("ready"); });
    const code = new URLSearchParams(window.location.search).get("code");
    if (code) supabase.auth.exchangeCodeForSession(code).then(({ error }) => { if (alive && !error) setState("ready"); });
    const t = setTimeout(() => { supabase.auth.getSession().then(({ data }) => { if (alive) setState((s) => (s === "checking" ? (data.session ? "ready" : "invalid") : s)); }); }, 2500);
    return () => { alive = false; clearTimeout(t); sub.subscription.unsubscribe(); };
  }, [supabase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(undefined);
    if (pw.length < 8) return setError("Password must be at least 8 characters.");
    if (pw !== pw2) return setError("Passwords do not match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setError(error.message);
    await supabase.auth.signOut();
    setState("done");
  }

  const input = "h-12 w-full border border-line bg-paper px-4 outline-none focus:border-ink";
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <div className="w-full max-w-sm">
        <Wordmark brand="unifai" />
        {state === "checking" && <p className="mt-10 text-stone">Checking your reset link…</p>}
        {state === "invalid" && (<><h1 className="display text-3xl mt-10">This link is invalid or has expired</h1>
          <p className="mt-3 text-stone">Request a new link from the sign-in page (or the app’s “Forgot password?”).</p></>)}
        {state === "done" && (<><h1 className="display text-3xl mt-10">Password updated</h1>
          <p className="mt-3 text-stone">You can now sign in to UNIFAI with your new password.</p></>)}
        {state === "ready" && (
          <form onSubmit={submit} className="mt-10 space-y-5">
            <h1 className="display text-3xl">Choose a new password</h1>
            <label className="block"><span className="eyebrow mb-2 block">New password</span><input className={input} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
            <label className="block"><span className="eyebrow mb-2 block">Confirm password</span><input className={input} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></label>
            {error && <p role="alert" className="border border-danger/40 px-4 py-3 text-sm text-danger">{error}</p>}
            <button disabled={busy} className="h-12 w-full bg-ink text-ivory hover:bg-clay-dark disabled:opacity-60">{busy ? "Saving…" : "Set new password"}</button>
          </form>)}
      </div>
    </main>
  );
}
