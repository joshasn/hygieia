"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

/**
 * Header account links. Signed out: "Log in" + "Register". Signed in: "My account".
 * Runs in the browser so the marketing pages stay statically generated; renders nothing until the session is known (no flash).
 */
export function AccountLinks({ variant }: { variant: "desktop" | "mobile" }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setSignedIn(!!session));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (signedIn === null) return null;

  if (variant === "desktop") {
    return signedIn ? (
      <Link href="/account" className="hidden sm:inline-flex h-10 items-center border border-ink px-4 text-sm hover:bg-ink hover:text-ivory transition-colors">My account</Link>
    ) : (
      <>
        <Link href="/login" className="hidden sm:inline-flex h-10 items-center px-3 text-sm hover:underline underline-offset-8">Log in</Link>
        <Link href="/register" className="hidden sm:inline-flex h-10 items-center border border-ink px-4 text-sm hover:bg-ink hover:text-ivory transition-colors">Register</Link>
      </>
    );
  }
  return signedIn ? (
    <Link href="/account" className="whitespace-nowrap sm:hidden font-medium">My account</Link>
  ) : (
    <>
      <Link href="/login" className="whitespace-nowrap sm:hidden">Log in</Link>
      <Link href="/register" className="whitespace-nowrap sm:hidden font-medium">Register</Link>
    </>
  );
}
