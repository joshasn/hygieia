"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Wordmark } from "@/components/ui/Wordmark";
import { createClient } from "@/utils/supabase/client";

const NAV = [{ href: "/inspiration", label: "Explore" }, { href: "/#categories", label: "Categories" }, { href: "/#ai-studio", label: "AI Studio" }];

/** Minimal header for the front page: logo, three links, sign in / get started (or My account when signed in). */
export function HomeHeader() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => sub.subscription.unsubscribe();
  }, []);
  return (
    <header className="sticky top-0 z-40 bg-ivory/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/hygieia" aria-label="HYGIEIA home"><Wordmark className="!text-xl !text-forest" /></Link>
        <nav aria-label="Main" className="hidden gap-8 text-sm sm:flex">
          {NAV.map((n) => <Link key={n.href} href={n.href} className="hover:text-forest">{n.label}</Link>)}
        </nav>
        <div className="flex items-center gap-2 text-sm">
          {signedIn === null ? null : signedIn ? <Link href="/account" className="inline-flex h-10 items-center rounded-full border border-forest px-5 text-forest hover:bg-forest hover:text-ivory">My account</Link> : (
            <>
              <Link href="/login" className="inline-flex h-10 items-center px-3 hover:text-forest">Sign in</Link>
              <Link href="/register" className="inline-flex h-10 items-center rounded-full bg-forest px-5 text-ivory hover:bg-forest-dark">Get Started</Link>
            </>)}
        </div>
      </div>
      <nav aria-label="Main (small screens)" className="mx-auto flex max-w-6xl gap-6 overflow-x-auto px-5 pb-3 text-sm sm:hidden">
        {NAV.map((n) => <Link key={n.href} href={n.href} className="whitespace-nowrap">{n.label}</Link>)}
      </nav>
    </header>
  );
}
