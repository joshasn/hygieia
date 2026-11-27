import Link from "next/link";
import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { SiteFooter } from "@/legacy-web/components/workspace/SiteFooter";
import { SearchBar } from "@/legacy-web/components/marketplace/SearchBar";
import { BusinessCard } from "@/legacy-web/components/marketplace/BusinessCard";
import { SampleNotice } from "@/legacy-web/components/marketplace/SampleNotice";
import { ImageSlot } from "@/components/ui/ImageSlot";
import { CATEGORIES, SITE } from "@/config/site";
import { POPULAR_SERVICES, SAMPLE_BUSINESSES } from "@/lib/sample-data";

export default function HomePage() {
  return (
    <>
      <section className="relative">
        <ImageSlot alt="Hero photography" ratio="h-[34rem] md:h-[44rem]" seed={4} label="Hero photography — replace with licensed image" />
        <div className="absolute inset-0 bg-gradient-to-b from-ink/50 via-transparent to-ink/50" />
        <SiteHeader tone="overlay" />
        <div className="absolute inset-x-0 bottom-0 pb-10 md:pb-16 text-ivory">
          <div className="container-x">
            <p className="eyebrow !text-ivory/80 mb-4">Philippine beauty, curated</p>
            <h1 className="display text-5xl md:text-8xl max-w-4xl">{SITE.tagline}</h1>
            <div className="mt-8 max-w-4xl text-ink"><SearchBar /></div>
          </div>
        </div>
      </section>

      <main>
        <section id="categories" className="container-x pt-20 scroll-mt-8">
          <div className="flex items-end justify-between mb-8">
            <h2 className="display text-3xl md:text-5xl">Explore categories</h2>
            <Link href="/discover" className="text-sm underline underline-offset-4">See all</Link>
          </div>
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {CATEGORIES.map((c, i) => (
              <li key={c.slug}>
                <Link href={`/discover?category=${c.slug}`} className="group block">
                  <ImageSlot alt={c.name} seed={i} ratio="aspect-[3/4]" label="" className="group-hover:opacity-90 transition-opacity" />
                  <p className="display text-xl mt-3">{c.name}</p>
                  <p className="text-xs text-stone">{c.blurb}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="container-x pt-24">
          <div className="flex items-end justify-between mb-3">
            <h2 className="display text-3xl md:text-5xl">Featured professionals</h2>
            <Link href="/discover" className="text-sm underline underline-offset-4">Discover more</Link>
          </div>
          <div className="mb-8"><SampleNotice /></div>
          <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLE_BUSINESSES.slice(0, 3).map((b, i) => <BusinessCard key={b.slug} b={b} seed={i} />)}
          </div>
        </section>

        <section id="inspiration" className="mt-24 bg-sand/60 py-20 scroll-mt-8">
          <div className="container-x">
            <p className="eyebrow mb-3">Discover inspiration</p>
            <h2 className="display text-3xl md:text-5xl max-w-2xl">Save a look. Find who can create it.</h2>
            <p className="mt-4 text-stone max-w-xl">Every business curates its own inspiration gallery — styles you can bring to your appointment.</p>
            <div className="mt-10 grid grid-cols-2 md:grid-cols-4 gap-4">
              {[1, 3, 5, 2].map((s, i) => <ImageSlot key={i} alt="Inspiration" seed={s} ratio={i % 2 ? "aspect-[3/4]" : "aspect-[4/5]"} label="Sample" />)}
            </div>
          </div>
        </section>

        <section className="container-x pt-24">
          <h2 className="display text-3xl md:text-5xl mb-8">Popular services</h2>
          <ul className="flex flex-wrap gap-3">
            {POPULAR_SERVICES.map((s) => (
              <li key={s}><Link href={`/discover?q=${encodeURIComponent(s)}`} className="inline-block border border-line px-5 py-3 text-sm hover:border-ink">{s}</Link></li>
            ))}
          </ul>
        </section>

        <section className="container-x pt-24">
          <div className="border border-ink p-8 md:p-14 grid md:grid-cols-2 gap-8 items-center">
            <h2 className="display text-3xl md:text-5xl">Run a beauty business?</h2>
            <div>
              <p className="text-stone mb-6">List your studio, manage your calendar and customers, and grow with tools built for the Philippines — whether you work solo or lead a team.</p>
              <Link href="/for-business" className="underline underline-offset-4">Learn about HYGIEIA for business →</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
