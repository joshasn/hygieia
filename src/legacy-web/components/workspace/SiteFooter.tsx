import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { CATEGORIES } from "@/config/site";

export function SiteFooter() {
  return (
    <footer className="border-t border-line mt-24 bg-sand/50">
      <div className="container-x py-16 grid gap-12 md:grid-cols-4">
        <div className="md:col-span-2">
          <Wordmark />
          <p className="mt-4 max-w-sm text-stone text-sm">Philippine beauty professionals and salons, all in one place — from independent artists to premium studios.</p>
        </div>
        <div>
          <p className="eyebrow mb-4">Explore</p>
          <ul className="space-y-2 text-sm">
            {CATEGORIES.map((c) => <li key={c.slug}><Link href={`/discover?category=${c.slug}`} className="hover:underline">{c.name}</Link></li>)}
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">HYGIEIA</p>
          <ul className="space-y-2 text-sm">
            <li><Link href="/for-business" className="hover:underline">For business</Link></li>
            <li><Link href="/register" className="hover:underline">Create account</Link></li>
            <li><Link href="/login" className="hover:underline">Sign in</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line"><p className="container-x py-5 text-xs text-stone">© {new Date().getFullYear()} HYGIEIA · Philippines · Prices in PHP</p></div>
    </footer>
  );
}
