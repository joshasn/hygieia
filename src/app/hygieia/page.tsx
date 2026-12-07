import type { Metadata } from "next";
import Link from "next/link";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { HomeHeader } from "@/components/home/HomeHeader";
import { SaveButton } from "@/components/home/SaveButton";
import { HOME_CATEGORIES, categoryCovers, featuredBusinesses, savedAmong, trending } from "@/lib/home-public";
import { pesos } from "@/lib/inspiration-public";
import { SITE } from "@/config/site";

const orgLd = { "@context": "https://schema.org", "@type": "Organization", name: SITE.name, url: SITE.url };

export const metadata: Metadata = { title: { absolute: "HYGIEIA — Your Beauty World, All in One App." }, alternates: { canonical: "/hygieia" } };

/** HYGIEIA: the beauty platform inside UNIFAI. Simple, like the app: look at work, find the artist, book. Published, approved content only. */
export default async function Home() {
  const [covers, feed, pros] = await Promise.all([categoryCovers(), trending(12), featuredBusinesses(4)]);
  const { signedIn, saved } = await savedAmong(feed.posts.map((p) => p.id));
  void signedIn;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgLd) }} />
      <HomeHeader />
      <main className="mx-auto max-w-6xl px-5 pb-20">
        {/* Hero: one headline, one search */}
        <section className="py-10 text-center md:py-14">
          <h1 className="display text-4xl sm:text-5xl md:text-6xl">Find your style. Find your artist.</h1>
          <p className="mx-auto mt-3 max-w-xl text-ink/70">Explore real work from local professionals, then book the one who fits.</p>
          <form action="/inspiration" role="search" className="mx-auto mt-6 flex max-w-2xl items-center rounded-full border border-line bg-paper pl-5 pr-1.5 shadow-sm focus-within:border-forest">
            <input name="q" maxLength={80} placeholder="Search nails, hair, lashes, tattoos..." aria-label="Search styles, services and businesses" className="h-12 flex-1 bg-transparent text-ink placeholder:text-stone focus:outline-none" />
            <button className="h-10 rounded-full bg-forest px-6 text-sm text-ivory hover:bg-forest-dark">Search</button>
          </form>
        </section>

        {/* Categories */}
        <section id="categories" aria-label="Categories" className="grid scroll-mt-24 grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
          {HOME_CATEGORIES.map((c, i) => (
            <Link key={c.slug} href={`/inspiration?category=${c.slug}`} className="group relative block aspect-[4/5] overflow-hidden rounded-2xl bg-sand">
              {covers[c.slug]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={covers[c.slug]!} alt="" loading={i < 2 ? "eager" : "lazy"} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                : <div className="size-full bg-gradient-to-br from-sand to-line" />}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/55 to-transparent px-4 pb-3 pt-10 font-serif text-xl text-white">{c.name}</span>
            </Link>))}
        </section>

        {/* Trending */}
        <section className="mt-16" aria-labelledby="trending">
          <div className="mb-5 flex items-end justify-between">
            <h2 id="trending" className="display text-3xl md:text-4xl">Trending looks</h2>
            <Link href="/inspiration" className="text-sm text-forest hover:underline">See all</Link>
          </div>
          {feed.error ? <p className="rounded-2xl bg-sand p-6 text-stone">We couldn’t load looks right now. Please refresh in a moment.</p>
            : feed.posts.length === 0 ? <p className="rounded-2xl border border-line bg-paper p-8 text-center text-stone">No looks have been published yet. Businesses share their real work here, so check back soon.</p>
            : (
              <ul className="columns-2 gap-4 md:columns-3 lg:columns-4">
                {feed.posts.map((p) => (
                  <li key={p.id} className="relative mb-5 break-inside-avoid">
                    <Link href={`/inspiration/${p.id}`} className="group block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.image_url} alt={p.title ?? p.category_name ?? "Inspiration"} loading="lazy" className="w-full rounded-2xl bg-sand transition-opacity group-hover:opacity-90" />
                      {p.category_name && <p className="mt-2 text-[11px] uppercase tracking-[0.14em] text-gold">{p.parent_category_name ?? p.category_name}</p>}
                      <p className="text-sm text-ink">{p.title ?? p.category_name ?? "Style"}</p>
                      <p className="text-xs text-stone">{p.business_name}{p.business_city ? ` · ${p.business_city}` : ""}</p>
                    </Link>
                    <SaveButton id={p.id} saved={saved.has(p.id)} />
                  </li>))}
              </ul>)}
        </section>

        {/* Featured professionals */}
        <section className="mt-16" aria-labelledby="pros">
          <h2 id="pros" className="display mb-5 text-3xl md:text-4xl">Featured professionals</h2>
          {pros.error ? <p className="rounded-2xl bg-sand p-6 text-stone">We couldn’t load professionals right now.</p>
            : pros.items.length === 0 ? <p className="rounded-2xl border border-line bg-paper p-8 text-center text-stone">Approved businesses will appear here.</p>
            : (
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {pros.items.map((b) => (
                  <li key={b.id} className="overflow-hidden rounded-2xl border border-line bg-paper">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {b.cover ? <img src={b.cover} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" /> : <div className="aspect-[4/3] bg-gradient-to-br from-sand to-line" />}
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-serif text-lg leading-tight">{b.name}{b.verified ? <span className="text-forest" title="Verified"> ✓</span> : null}</h3>
                        {b.reviews > 0 && <span className="whitespace-nowrap text-sm">★ {b.rating.toFixed(1)} <span className="text-stone">({b.reviews})</span></span>}
                      </div>
                      <p className="mt-1 text-sm text-stone">{b.city ?? "Philippines"}{b.minPriceMinor > 0 ? ` · From ${pesos(b.minPriceMinor)}` : ""}</p>
                      <Link href={`/inspiration?q=${encodeURIComponent(b.name)}`} className="mt-4 inline-flex h-10 items-center rounded-full bg-forest px-5 text-sm text-ivory hover:bg-forest-dark">View profile</Link>
                    </div>
                  </li>))}
              </ul>)}
        </section>

        {/* AI Studio */}
        <section id="ai-studio" className="mt-16 scroll-mt-24 rounded-3xl bg-forest px-6 py-10 text-ivory md:px-12 md:py-14">
          <p className="text-[11px] uppercase tracking-[0.2em] text-gold">HYGIEIA AI Studio</p>
          <h2 className="display mt-2 text-3xl md:text-5xl">Imagine your next look.</h2>
          <p className="mt-3 max-w-lg text-ivory/80">Upload a photo, describe your idea and create your own design inspiration. Available in the HYGIEIA app.</p>
          <Link href="/download" className="mt-6 inline-flex h-12 items-center rounded-full bg-ivory px-7 text-sm font-medium text-forest hover:bg-white">Create My Look</Link>
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
