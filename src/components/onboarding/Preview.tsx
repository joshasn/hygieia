import { CalendarCheck, Clock, MapPin, ShoppingBag, Store } from "lucide-react";
import { WEEKDAYS, getCategory } from "@/lib/onboarding/registry";
import type { OnboardingDraft } from "@/lib/onboarding/types";
import { Card } from "./ui";
import { CategoryIcon } from "./Steps";

const fmtTime = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/** Read-only preview of the listing as customers would see it once (and only if) it is approved. */
export function ListingPreview({ draft }: { draft: OnboardingDraft }) {
  const cat = getCategory(draft.category); if (!cat) return null;
  const { info: i, availability: a } = draft;
  const showPrice = (it: OnboardingDraft["items"][number]) => (cat.offer.fields.includes("priceMode") && it.priceMode === "quote" ? "Quotation required" : `${cat.offer.fields.includes("priceMode") ? "From " : ""}₱${Number(it.price || 0).toLocaleString()}`);
  const meta = (it: OnboardingDraft["items"][number]) => [it.duration && `${it.duration} min`, it.prepTime && `${it.prepTime} min prep`, it.quantity && `${it.quantity} in stock`, it.employees && it.employees].filter(Boolean).join(" · ");
  const options = [a.acceptsAppointments && (cat.id === "services" ? "Appointments & quote requests" : "Online booking"), a.acceptsOrders && "Online ordering", a.pickupAvailable && "Pickup"].filter(Boolean) as string[];
  return (
    <article className="overflow-hidden rounded-2xl border border-edge bg-card shadow-[0_1px_2px_rgba(38,36,31,0.04)]" aria-label="Listing preview">
      <div className="relative aspect-[3/1] bg-olive-soft">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {i.cover ? <img src={i.cover} alt="Cover" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-olive/50"><Store size={32} aria-hidden /></div>}
      </div>
      <div className="px-5 pb-6 sm:px-8">
        <div className="-mt-9 flex items-end gap-4">
          <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-2xl border-4 border-card bg-olive-soft">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.logo ? <img src={i.logo} alt="Logo" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-olive-dark"><CategoryIcon icon={cat.icon} /></div>}
          </div>
        </div>
        <h2 className="mt-3 font-serif text-2xl text-charcoal">{i.name}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>{cat.name} · {draft.businessType}</span>
          <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{i.address}</span>
        </p>
        <p className="mt-4 text-sm leading-relaxed text-charcoal/90">{i.description}</p>

        <h3 className="mt-7 text-sm font-medium text-charcoal">{cat.offer.heading}</h3>
        <ul className="mt-3 divide-y divide-edge rounded-xl border border-edge">
          {draft.items.map((it) => (
            <li key={it.id} className="flex gap-3 p-3.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {it.photo && <img src={it.photo} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />}
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-3 text-sm"><span className="font-medium text-charcoal">{it.name}</span><span className="shrink-0 text-charcoal">{showPrice(it)}</span></p>
                {meta(it) && <p className="text-xs text-muted">{meta(it)}</p>}
                {it.description && <p className="mt-1 text-xs text-charcoal/80">{it.description}</p>}
                {cat.offer.fields.includes("available") && !it.available && <p className="mt-1 text-xs text-muted">Currently unavailable</p>}
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-7 grid gap-6 sm:grid-cols-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-medium text-charcoal"><Clock size={15} aria-hidden />Opening hours</h3>
            <dl className="mt-3 space-y-1.5 text-sm">
              {a.hours.map((h) => <div key={h.day} className="flex justify-between gap-3"><dt className="text-muted">{WEEKDAYS[h.day]}</dt><dd className="text-charcoal">{h.open ? `${fmtTime(h.opens)} – ${fmtTime(h.closes)}` : "Closed"}</dd></div>)}
            </dl>
            <p className="mt-2 text-xs text-muted">Time zone: {a.timeZone}</p>
          </div>
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-medium text-charcoal">{a.acceptsOrders ? <ShoppingBag size={15} aria-hidden /> : <CalendarCheck size={15} aria-hidden />}How to book or order</h3>
            <ul className="mt-3 space-y-1.5 text-sm text-charcoal">{options.map((o) => <li key={o}>{o}</li>)}</ul>
            {a.acceptsOrders && <p className="mt-2 text-xs text-muted">Typical preparation: {a.prepMinutes} min</p>}
            {a.acceptsAppointments && <p className="mt-2 text-xs text-muted">Minimum notice: {a.bookingLeadHours} h</p>}
          </div>
        </div>
      </div>
    </article>
  );
}

export const PreviewNotice = () => (
  <Card className="!p-4 text-sm text-charcoal/90 sm:!p-4">This is how your listing will look. It is <strong>not live</strong>: customers can&apos;t see it until UNIFAI approves it.</Card>
);
