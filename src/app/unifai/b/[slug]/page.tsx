import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin } from "lucide-react";
import { WEEKDAYS, getCategory } from "@/lib/onboarding/registry";
import { UnifaiShell } from "@/components/unifai/Shell";
import { businessDetail, peso } from "@/lib/unifai/discovery";
import { OrderPanel } from "@/components/unifai/OrderPanel";
import { QuoteForm } from "@/components/unifai/QuoteForm";

export const revalidate = 60;
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await businessDetail((await params).slug);
  return { title: d ? d.biz.name : "Business" };
}

const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const HEADINGS = { beauty: "Services", food: "Menu", shopping: "Products", services: "Services" } as const;
const NOTES = {
  beauty: "Book appointments in the HYGIEIA app.",
  food: "Orders are for pickup and paid at the shop.",
  shopping: "Orders are for pickup and paid at the shop.",
  services: "Quotes are free. Nothing is charged when you send a request.",
} as const;

export default async function BusinessPage({ params }: Props) {
  const d = await businessDetail((await params).slug);
  if (!d) notFound();
  const { biz, hours, items } = d; const cat = getCategory(biz.vertical);
  return (
    <UnifaiShell>
      <Link href={`/unifai/${biz.vertical}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-charcoal"><ArrowLeft size={14} aria-hidden />{cat?.name}</Link>
      <article className="mt-4 overflow-hidden rounded-2xl border border-edge bg-card">
        <div className="aspect-[3/1] bg-olive-soft">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {biz.cover && <img src={biz.cover} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="p-5 sm:p-8">
          <h1 className="font-serif text-3xl">{biz.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted"><span>{cat?.name}</span>{biz.city && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{[biz.barangay, biz.city].filter(Boolean).join(", ")}</span>}</p>
          {biz.description && <p className="mt-4 text-charcoal/90">{biz.description}</p>}

          {(biz.vertical === "food" || biz.vertical === "shopping") ? (
            <OrderPanel slug={biz.slug} businessId={biz.id} heading={HEADINGS[biz.vertical]} acceptsOrders
              items={items.filter((i) => i.kind !== "service" && i.price !== null).map((i) => ({ id: i.id, kind: i.kind as "menu" | "product", name: i.name, description: i.description, priceMinor: Math.round((i.price ?? 0) * 100), meta: i.meta, unavailable: !!i.unavailable }))} />
          ) : (
            <>
              <h2 className="mt-8 text-sm font-medium">{HEADINGS[biz.vertical]}</h2>
              {items.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing listed yet.</p> : (
                <ul className="mt-3 divide-y divide-edge rounded-xl border border-edge">
                  {items.map((it) => (
                    <li key={it.id} className="p-3.5">
                      <p className="flex justify-between gap-3 text-sm"><span className="font-medium">{it.name}</span><span className="shrink-0">{it.price === null ? "Quotation required" : peso(it.price)}</span></p>
                      {it.meta.length > 0 && <p className="text-xs text-muted">{it.meta.join(" · ")}</p>}
                      {it.description && <p className="mt-1 text-xs text-charcoal/80">{it.description}</p>}
                    </li>
                  ))}
                </ul>
              )}
              {biz.vertical === "services" && <QuoteForm slug={biz.slug} businessId={biz.id} services={items.map((i) => ({ id: i.id, name: i.name, quote: i.price === null }))} />}
            </>
          )}

          {hours.length > 0 && (
            <>
              <h2 className="mt-8 flex items-center gap-1.5 text-sm font-medium"><Clock size={15} aria-hidden />Opening hours</h2>
              <dl className="mt-3 max-w-sm space-y-1.5 text-sm">
                {hours.map((h) => <div key={h.weekday} className="flex justify-between gap-3"><dt className="text-muted">{WEEKDAYS[h.weekday]}</dt><dd>{h.closed || !h.opens || !h.closes ? "Closed" : `${t12(h.opens)} – ${t12(h.closes)}`}</dd></div>)}
              </dl>
            </>
          )}
          <p className="mt-8 rounded-xl bg-olive-soft px-4 py-3 text-sm text-olive-dark">{NOTES[biz.vertical]}</p>
        </div>
      </article>
    </UnifaiShell>
  );
}
