"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Wordmark } from "@/components/ui/Wordmark";
import { businessLogin } from "../actions";

export default function BusinessLogin() {
  const [state, action, pending] = useActionState(businessLogin, undefined);
  const input = "h-12 w-full border border-line bg-paper px-4 outline-none focus:border-ink";
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <form action={action} className="w-full max-w-sm space-y-5">
        <Wordmark />
        <div><p className="eyebrow">Business workspace</p><h1 className="display text-3xl mt-2">Sign in</h1>
          <p className="mt-2 text-sm text-stone">Use the same HYGIEIA account you use in the app.</p></div>
        <label className="block"><span className="eyebrow mb-2 block">Email</span><input className={input} type="email" name="email" autoComplete="email" required /></label>
        <label className="block"><span className="eyebrow mb-2 block">Password</span><input className={input} type="password" name="password" autoComplete="current-password" required /></label>
        {state?.error && <p role="alert" className="border border-danger/40 px-4 py-3 text-sm text-danger">{state.error}</p>}
        <button disabled={pending} className="h-12 w-full bg-ink text-ivory hover:bg-clay-dark disabled:opacity-60">{pending ? "Signing in…" : "Sign in"}</button>
        <p className="text-xs text-stone">Business access is granted only after your application is approved or you accept a team invitation. <Link href="/for-businesses" className="underline">Apply for a business account</Link></p>
      </form>
    </main>
  );
}
