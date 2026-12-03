import type { Metadata } from "next";
import Link from "next/link";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { PAGE_SIZE, browse, fetchTopics } from "@/lib/inspiration-public";

export const metadata: Metadata = {
  title: "Inspiration",
  description: "Browse real nail, lash, hair, brow and tattoo work published by HYGIEIA businesses. Save looks and book in the app.",
  alternates: { canonical: "/inspiration" },
};

type SP = { q?: string; category?: string; page?: string };
const href = (s: { q?: string; category?: string; page?: number }) => {
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q); if (s.category) p.set("category", s.category); if (s.page && s.page > 1) p.set("page", String(s.page));
  const qs = p.toString(); return qs ? `/inspiration?${qs}` : "/inspiration";
};
const chip = (on: boolean) => `inline-flex whitespace-nowrap rounded-full border px-4 py-2 text-sm transition-colors ${on ? "border-ink bg-ink text-ivory" : "border-line bg-paper text-ink hover:border-ink"}`;

export default async function InspirationPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80).trim();
  const page = Math.min(Math.max(parseInt(sp.page ?? "1", 10) || 1, 1), 200);
  const topics = await fetchTopics();
  const tops = topics.filter((t) => !t.parent_id);
  const active = topics.find((t) => t.slug === sp.category);
  const category = active?.slug;
  const topSlug = active ? (active.parent_id ? topics.find((t) => t.id === active.parent_id)?.slug : active.slug) : undefined;
  const topId = tops.find((t) => t.slug === topSlug)?.id;
  const subs = topId ? topics.filter((t) => t.parent_id === topId) : [];
  const posts = await browse({ q, category, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE + 1 });
  const hasMore = posts.length > PAGE_SIZE; const shown = posts.slice(0, PAGE_SIZE);

  return (
    <>
      <MarketingHeader />
      <main className="container-x py-12 md:py-16">
        <p className="eyebrow mb-3">Inspiration</p>
        <h1 className="display text-4xl md:text-6xl">Find a look</h1>
        <p className="mt-4 max-w-2xl text-ink/75">Real work published by HYGIEIA businesses. Save looks to boards and book the artist in the app.</p>

        <form action="/inspiration" className="mt-8 flex max-w-xl gap-2" role="search">
          {category && <input type="hidden" name="category" value={category} />}
          <input name="q" defaultValue={q} maxLength={80} placeholder="Try “pink chrome almond nails”" aria-label="Search inspiration" className="h-12 flex-1 border border-line bg-paper px-4 text-ink placeholder:text-stone" />
          <button className="h-12 bg-ink px-6 text-sm text-ivory hover:bg-clay-dark">Search</button>
        </form>

        <nav aria-label="Categories" className="mt-6 flex gap-2 overflow-x-auto pb-1">
          <Link href={href({ q })} className={chip(!category)}>All</Link>
          {tops.map((t) => <Link key={t.id} href={href({ q, category: t.slug })} className={chip(topSlug === t.slug)}>{t.name}</Link>)}
        </nav>
        {subs.length > 0 && (
          <nav aria-label="Subcategories" className="mt-3 flex gap-2 overflow-x-auto pb-1">
            <Link href={href({ q, category: topSlug })} className={chip(category === topSlug)}>All {tops.find((t) => t.slug === topSlug)?.name}</Link>
            {subs.map((t) => <Link key={t.id} href={href({ q, category: t.slug })} className={chip(category === t.slug)}>{t.name}</Link>)}
          </nav>)}

        {shown.length === 0 ? (
          <div className="mt-12 max-w-xl">
            <p className="text-ink">{q || category ? "Nothing published matches that yet. Try a different word or category." : "No inspiration has been published yet. Businesses share their own work here, so check back soon."}</p>
            {(q || category) && <Link href="/inspiration" className="mt-4 inline-block underline underline-offset-4">Clear search and filters</Link>}
          </div>
        ) : (
          <ul className="mt-10 columns-2 gap-4 md:columns-3 lg:columns-4">
            {shown.map((p) => (
              <li key={p.id} className="mb-5 break-inside-avoid">
                <Link href={`/inspiration/${p.id}`} className="group block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image_url} alt={p.title ?? p.category_name ?? "Inspiration"} loading="lazy" className="w-full rounded-2xl bg-sand transition-opacity group-hover:opacity-90" />
                  <p className="mt-2 text-sm text-ink">{p.title ?? p.category_name ?? "Style"}</p>
                  <p className="text-xs text-stone">{p.business_name}{p.business_city ? ` · ${p.business_city}` : ""}</p>
                </Link>
              </li>))}
          </ul>)}

        {(page > 1 || hasMore) && (
          <div className="mt-8 flex items-center gap-6 text-sm">
            {page > 1 && <Link href={href({ q, category, page: page - 1 })} className="underline underline-offset-4">← Previous</Link>}
            <span className="text-stone">Page {page}</span>
            {hasMore && <Link href={href({ q, category, page: page + 1 })} className="underline underline-offset-4">Next →</Link>}
          </div>)}
        <p className="mt-12 max-w-xl text-sm text-stone">Designs are examples of work published by each business. Results vary by client; a business can’t guarantee an exact reproduction.</p>
      </main>
      <MarketingFooter />
    </>
  );
}
