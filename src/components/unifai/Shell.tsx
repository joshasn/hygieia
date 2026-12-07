import Link from "next/link";
import { CATEGORIES } from "@/lib/onboarding/registry";

export function UnifaiShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-cream text-charcoal">
      <header className="border-b border-edge">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-5">
          <Link href="/" className="text-lg font-semibold tracking-[0.28em]">UNIFAI</Link>
          <nav aria-label="Categories" className="flex items-center gap-1 overflow-x-auto text-sm">
            {CATEGORIES.map((c) => <Link key={c.id} href={`/unifai/${c.id}`} className="whitespace-nowrap rounded-lg px-3 py-1.5 text-muted hover:text-charcoal">{c.name}</Link>)}
            <Link href="/unifai/orders" className="whitespace-nowrap rounded-lg px-3 py-1.5 text-muted hover:text-charcoal">My orders</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8 sm:py-12">{children}</main>
      <footer className="border-t border-edge py-8 text-center text-xs text-muted">
        <p><Link href="/business/onboarding" className="underline underline-offset-4 hover:text-charcoal">List your business on UNIFAI</Link></p>
        <p className="mt-2">Beauty on UNIFAI is powered by <Link href="/hygieia" className="underline underline-offset-4 hover:text-charcoal">HYGIEIA</Link></p>
      </footer>
    </div>
  );
}
