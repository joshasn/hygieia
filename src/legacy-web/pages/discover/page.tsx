import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { SiteFooter } from "@/legacy-web/components/workspace/SiteFooter";
import { SearchBar } from "@/legacy-web/components/marketplace/SearchBar";
import { FilterPanel, type DiscoverParams } from "@/legacy-web/components/marketplace/FilterPanel";
import { BusinessCard } from "@/legacy-web/components/marketplace/BusinessCard";
import { SampleNotice } from "@/legacy-web/components/marketplace/SampleNotice";
import { SAMPLE_BUSINESSES, minPrice } from "@/lib/sample-data";

export const metadata = { title: "Discover" };

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<DiscoverParams> }) {
  const v = await searchParams;
  const q = v.q?.toLowerCase().trim();

  let list = SAMPLE_BUSINESSES.filter((b) =>
    (!q || [b.name, b.city, b.tagline, ...b.services.map((s) => s.name)].some((t) => t.toLowerCase().includes(q))) &&
    (!v.category || b.category === v.category) &&
    (!v.city || b.city === v.city) &&
    (!v.maxPrice || minPrice(b) <= Number(v.maxPrice)) &&
    (!v.minRating || b.rating >= Number(v.minRating)) &&
    (v.today !== "1" || b.availableToday));

  // Price tier never influences ranking. Default order is neutral (alphabetical).
  const sorters: Record<string, (a: typeof list[number], b: typeof list[number]) => number> = {
    rating: (a, b) => b.rating - a.rating,
    price_asc: (a, b) => minPrice(a) - minPrice(b),
    price_desc: (a, b) => minPrice(b) - minPrice(a),
  };
  list = [...list].sort(sorters[v.sort ?? ""] ?? ((a, b) => a.name.localeCompare(b.name)));

  return (
    <>
      <SiteHeader />
      <main className="container-x py-10 md:py-14">
        <p className="eyebrow mb-3">Discover</p>
        <h1 className="display text-4xl md:text-6xl mb-8">Find your artist.</h1>
        <SearchBar values={v} />
        <div className="mt-6"><SampleNotice /></div>
        <div className="mt-10 grid gap-10 lg:grid-cols-[16rem_1fr]">
          <aside aria-label="Filters">
            <details className="lg:hidden border border-line bg-paper">
              <summary className="cursor-pointer list-none px-4 h-12 flex items-center justify-between text-sm">Filters &amp; sort <span aria-hidden>+</span></summary>
              <div className="p-4 border-t border-line"><FilterPanel v={v} /></div>
            </details>
            <div className="hidden lg:block"><FilterPanel v={v} /></div>
          </aside>
          <section aria-label="Results">
            <p className="text-sm text-stone mb-6">{list.length} {list.length === 1 ? "result" : "results"}</p>
            {list.length === 0 ? (
              <p className="py-16 text-center text-stone">No businesses match those filters. Try widening your search.</p>
            ) : (
              <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((b, i) => <BusinessCard key={b.slug} b={b} seed={i} />)}
              </div>
            )}
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
