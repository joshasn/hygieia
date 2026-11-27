import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { MAIN_NAV } from "@/config/site";

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-ivory/90 backdrop-blur">
      <div className="container-x flex h-16 md:h-20 items-center justify-between gap-6">
        <Link href="/" aria-label="HYGIEIA home"><Wordmark className="!text-xl md:!text-2xl" /></Link>
        <nav aria-label="Main" className="hidden lg:flex gap-8 text-sm">
          {MAIN_NAV.map((n) => <Link key={n.href} href={n.href} className="hover:underline underline-offset-8">{n.label}</Link>)}
        </nav>
        <Link href="/#download" className="inline-flex h-10 items-center bg-ink px-5 text-sm text-ivory hover:bg-clay-dark transition-colors">Download App</Link>
      </div>
      <nav aria-label="Mobile" className="lg:hidden container-x flex gap-5 overflow-x-auto pb-3 text-sm">
        {MAIN_NAV.map((n) => <Link key={n.href} href={n.href} className="whitespace-nowrap">{n.label}</Link>)}
      </nav>
    </header>
  );
}
