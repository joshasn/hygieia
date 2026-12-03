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
        <div className="flex items-center gap-2 md:gap-3">
          <Link href="/business/login" className="hidden sm:inline-flex h-10 items-center px-3 text-sm hover:underline underline-offset-8">Log in</Link>
          <Link href="/for-businesses" className="hidden sm:inline-flex h-10 items-center border border-ink px-4 text-sm hover:bg-ink hover:text-ivory transition-colors">Register</Link>
          <Link href="/#download" className="inline-flex h-10 items-center bg-ink px-5 text-sm text-ivory hover:bg-clay-dark transition-colors">Download App</Link>
        </div>
      </div>
      <nav aria-label="Mobile" className="lg:hidden container-x flex gap-5 overflow-x-auto pb-3 text-sm">
        {MAIN_NAV.map((n) => <Link key={n.href} href={n.href} className="whitespace-nowrap">{n.label}</Link>)}
        <Link href="/business/login" className="whitespace-nowrap sm:hidden">Log in</Link>
        <Link href="/for-businesses" className="whitespace-nowrap sm:hidden font-medium">Register</Link>
      </nav>
    </header>
  );
}
