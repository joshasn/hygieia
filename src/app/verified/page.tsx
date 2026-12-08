import type { Metadata } from "next";
import Link from "next/link";
import { UnifaiShell } from "@/components/unifai/Shell";

export const metadata: Metadata = { title: { absolute: "Email verified · UNIFAI" }, robots: { index: false } };

export default function Verified() {
  return (
    <UnifaiShell>
      <div className="max-w-xl">
        <p className="text-xs uppercase tracking-[0.18em] text-muted">All set</p>
        <h1 className="mt-2 font-serif text-4xl text-charcoal">Your email is verified.</h1>
        <p className="mt-4 text-charcoal/80">Your UNIFAI account is ready. Sign in to order, book and manage your plans.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/login" className="inline-flex h-11 items-center rounded-xl bg-olive px-5 text-sm font-medium text-white hover:bg-olive-dark">Sign in</Link>
          <Link href="/" className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive">Browse businesses</Link>
        </div>
        <p className="mt-6 text-sm text-muted">Booking beauty appointments from your phone? Get the <Link href="/download" className="underline underline-offset-4 hover:text-charcoal">HYGIEIA app</Link>.</p>
      </div>
    </UnifaiShell>
  );
}
