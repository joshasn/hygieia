import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { ReportPost } from "@/components/inspiration/ReportPost";
import { createClient } from "@/utils/supabase/server";
import { Post, browse, fetchPost, pesos, similarByLook } from "@/lib/inspiration-public";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ report?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params; const p = await fetchPost(id);
  if (!p) return { title: "Inspiration", robots: { index: false } };
  const title = p.title ?? p.style_name ?? "Inspiration";
  return { title, description: `${title}. Published work by ${p.business_name}${p.business_city ? ` in ${p.business_city}` : ""}.`, alternates: { canonical: `/inspiration/${p.id}` }, openGraph: { title, images: [p.image_url] } };
}

function Strip({ title, posts }: { title: string; posts: Post[] }) {
  if (!posts.length) return null;
  return (
    <section className="mt-14">
      <h2 className="display text-2xl md:text-3xl">{title}</h2>
      <ul className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5">
        {posts.map((p) => (
          <li key={p.id}>
            <Link href={`/inspiration/${p.id}`} className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.image_url} alt={p.title ?? "Inspiration"} loading="lazy" className="aspect-[3/4] w-full rounded-xl bg-sand object-cover" />
              <p className="mt-1 truncate text-sm text-ink">{p.title ?? p.business_name}</p>
            </Link>
          </li>))}
      </ul>
    </section>);
}

export default async function InspirationPost({ params, searchParams }: Props) {
  const { id } = await params;
  const { report } = await searchParams;
  const post = await fetchPost(id);
  if (!post) notFound();
  const [same, visual] = await Promise.all([browse({ business: post.business_id, exclude: post.id, limit: 10 }), similarByLook(post.id, 30)]);
  const byLook = visual.filter((p) => p.business_id !== post.business_id).slice(0, 10);
  const similar = byLook.length ? byLook : post.category_slug ? (await browse({ category: post.category_slug, exclude: post.id, limit: 30 })).filter((p) => p.business_id !== post.business_id).slice(0, 10) : [];
  const { data: { user } } = await (await createClient()).auth.getUser();
  const trail = [post.parent_category_name, post.category_name].filter(Boolean).join(" · ");

  return (
    <>
      <MarketingHeader />
      <main className="container-x py-10 md:py-14">
        <Link href="/inspiration" className="text-sm text-stone underline underline-offset-4">← All inspiration</Link>
        <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_26rem]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={post.image_url} alt={post.title ?? post.category_name ?? "Inspiration"} className="w-full rounded-2xl bg-sand" />
          <div>
            {trail && <p className="eyebrow mb-3">{trail}</p>}
            <h1 className="display text-3xl md:text-5xl">{post.title ?? post.style_name ?? "Style"}</h1>
            {(post.description || post.caption) && <p className="mt-4 text-ink/75">{post.description ?? post.caption}</p>}
            {post.tags.length > 0 && <ul className="mt-4 flex flex-wrap gap-2">{post.tags.map((t) => <li key={t} className="rounded-full bg-sand px-3 py-1 text-xs text-ink">#{t}</li>)}</ul>}

            <div className="mt-8 border border-line bg-paper p-5">
              <p className="text-[11px] uppercase tracking-widest text-stone">Published work by</p>
              <p className="display mt-1 text-2xl">{post.business_name}{post.business_verified ? " ✓" : ""}</p>
              {post.business_city && <p className="text-stone">{post.business_city}</p>}
              {post.staff_name && <p className="text-stone">Artist: {post.staff_name}</p>}
              {post.service_name && (
                <div className="mt-4 border-t border-line pt-4">
                  <p className="font-medium text-ink">{post.service_name}</p>
                  <p className="text-stone">{[post.service_price_minor != null ? pesos(post.service_price_minor) : null, post.service_duration_minutes ? `${post.service_duration_minutes} min` : null].filter(Boolean).join(" · ")}</p>
                </div>)}
            </div>

            <Link href="/#download" className="mt-6 inline-flex h-12 w-full items-center justify-center bg-ink px-6 text-ivory hover:bg-clay-dark">Get the app to book this style</Link>
            <p className="mt-3 text-sm text-stone">Saving to boards and booking happen in the HYGIEIA app.</p>
            <ReportPost id={post.id} signedIn={!!user} status={report} />
            <p className="mt-6 text-xs leading-relaxed text-stone">Shown as an example of this business’s published work. Results vary by client; the business can’t guarantee an exact reproduction.</p>
          </div>
        </div>
        <Strip title={`More from ${post.business_name}`} posts={same} />
        <Strip title={byLook.length ? "Similar styles (by look) from other businesses" : "More in this category from other businesses"} posts={similar} />
      </main>
      <MarketingFooter />
    </>
  );
}
