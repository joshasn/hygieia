import { notFound } from "next/navigation";
import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { SiteFooter } from "@/legacy-web/components/workspace/SiteFooter";
import { ImageSlot } from "@/components/ui/ImageSlot";
import { Button } from "@/components/ui/Button";
import { SampleNotice } from "@/legacy-web/components/marketplace/SampleNotice";
import { formatPHP, LOCALE } from "@/config/locale";
import { CATEGORIES } from "@/config/site";
import { SAMPLE_REVIEWS, getSampleBusiness } from "@/lib/sample-data";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const b = getSampleBusiness((await params).slug);
  return { title: b?.name ?? "Business" };
}

export default async function BusinessProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const b = getSampleBusiness((await params).slug);
  if (!b) notFound();
  const cat = CATEGORIES.find((c) => c.slug === b.category)?.name;

  return (
    <>
      <SiteHeader />
      <ImageSlot alt={`${b.name} cover`} ratio="h-64 md:h-[26rem]" seed={2} label="Cover image" />
      <main className="container-x">
        <div className="grid gap-12 lg:grid-cols-[1fr_22rem] pt-10">
          <div>
            <p className="eyebrow mb-3">{cat} · {b.city}</p>
            <h1 className="display text-4xl md:text-6xl">{b.name}</h1>
            <p className="mt-3 text-stone">{b.tagline}</p>
            <p className="mt-4 text-sm">★ {b.rating.toFixed(1)} <span className="text-stone">· {b.reviews} reviews · {b.barangay}, {b.city}</span></p>
            <div className="mt-6"><SampleNotice /></div>
            <p className="mt-8 max-w-2xl leading-relaxed">{b.about}</p>

            <section aria-labelledby="portfolio" className="mt-16">
              <h2 id="portfolio" className="display text-3xl mb-6">Portfolio</h2>
              <div className="columns-2 md:columns-3 gap-3 [&>*]:mb-3">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <ImageSlot key={i} alt={`Portfolio item ${i + 1}`} seed={i + 1} ratio={i % 3 === 0 ? "aspect-[3/4]" : "aspect-square"} label="Sample" />
                ))}
              </div>
            </section>

            <section aria-labelledby="services" className="mt-16">
              <h2 id="services" className="display text-3xl mb-6">Services &amp; prices</h2>
              <ul className="divide-y divide-line border-y border-line">
                {b.services.map((s) => (
                  <li key={s.name} className="flex items-center justify-between py-5 gap-4">
                    <div><p>{s.name}</p><p className="text-xs text-stone">{s.minutes} min</p></div>
                    <p className="whitespace-nowrap">{formatPHP(s.priceMinor)}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="inspo" className="mt-16">
              <p className="eyebrow mb-2">By {b.name.replace(" (sample)", "")}</p>
              <h2 id="inspo" className="display text-3xl mb-6">Inspiration</h2>
              {b.inspiration.map((g, gi) => (
                <div key={g.category} className="mb-8">
                  <h3 className="text-sm mb-3">{g.category}</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {g.styles.map((s, i) => (
                      <figure key={s}><ImageSlot alt={s} seed={gi * 3 + i} ratio="aspect-[3/4]" label="Sample" /><figcaption className="text-xs text-stone mt-2">{s}</figcaption></figure>
                    ))}
                  </div>
                </div>
              ))}
            </section>

            <section aria-labelledby="reviews" className="mt-16">
              <h2 id="reviews" className="display text-3xl mb-6">Reviews</h2>
              <ul className="space-y-6">
                {SAMPLE_REVIEWS.map((r, i) => (
                  <li key={i} className="border-b border-line pb-6"><p className="text-sm">{"★".repeat(r.rating)} <span className="text-stone">· {r.author}</span></p><p className="mt-2 max-w-2xl">{r.body}</p></li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="lg:sticky lg:top-6 self-start border border-line bg-paper p-6">
            <p className="eyebrow mb-2">Book</p>
            <p className="display text-2xl mb-1">From {formatPHP(Math.min(...b.services.map((s) => s.priceMinor)))}</p>
            <p className="text-xs text-stone mb-6">Times shown in {LOCALE.timezone} (PHT)</p>
            <Button disabled className="w-full">Booking opens in Phase 2</Button>
            <p className="mt-3 text-xs text-stone">This is a sample listing. No appointment is created and nothing is confirmed.</p>
          </aside>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
