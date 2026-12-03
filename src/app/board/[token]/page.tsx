import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { createClient } from "@/utils/supabase/server";

// A customer-shared inspiration board. Reads through get_shared_board(): link-shared boards only, published posts only,
// never private reference photos. Not indexed.
export const metadata: Metadata = { title: "Shared inspiration board", robots: { index: false, follow: false } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = { board_title: string; board_description: string | null; post_id: string | null; image_url: string | null; title: string | null; business_name: string | null; business_slug: string | null };

export default async function SharedBoard({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();
  const { data } = await (await createClient()).rpc("get_shared_board", { p_token: token });
  const rows = (data ?? []) as Row[];
  if (!rows.length) notFound();
  const items = rows.filter((r) => r.post_id && r.image_url);
  return (
    <>
      <MarketingHeader />
      <main className="container-x py-12 md:py-16">
        <p className="eyebrow mb-3">Shared board</p>
        <h1 className="display text-4xl md:text-6xl">{rows[0].board_title}</h1>
        {rows[0].board_description && <p className="mt-4 max-w-2xl text-ink/75">{rows[0].board_description}</p>}
        {items.length === 0 ? <p className="mt-10 text-stone">This board has no designs yet.</p> : (
          <ul className="mt-10 columns-2 gap-4 md:columns-3 lg:columns-4">
            {items.map((r) => (
              <li key={r.post_id} className="mb-4 break-inside-avoid">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.image_url!} alt={r.title ?? "Inspiration"} loading="lazy" className="w-full rounded-2xl bg-sand" />
                <p className="mt-2 text-sm text-ink">{r.title}</p>
                <p className="text-xs text-stone">{r.business_name}</p>
              </li>))}
          </ul>)}
        <p className="mt-12 max-w-xl text-sm text-stone">Designs are examples of work published by each business. Open the HYGIEIA app to save them and book.</p>
      </main>
      <MarketingFooter />
    </>
  );
}
