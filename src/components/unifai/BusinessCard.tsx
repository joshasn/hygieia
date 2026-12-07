import Link from "next/link";
import { MapPin, Star } from "lucide-react";
import { getCategory } from "@/lib/onboarding/registry";
import { CategoryIcon } from "@/components/onboarding/Steps";
import type { Listing } from "@/lib/unifai/discovery";
import { peso } from "@/lib/unifai/discovery";

export function BusinessCard({ b }: { b: Listing }) {
  const cat = getCategory(b.vertical);
  return (
    <Link href={`/unifai/b/${b.slug}`} className="group block overflow-hidden rounded-2xl border border-edge bg-card shadow-[0_1px_2px_rgba(38,36,31,0.04)] transition-colors hover:border-olive/60">
      <div className="relative aspect-[16/9] bg-olive-soft">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.cover ? <img src={b.cover} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-olive/60">{cat && <CategoryIcon icon={cat.icon} size={30} />}</div>}
      </div>
      <div className="p-4">
        <p className="text-xs text-muted">{cat?.name}{b.vertical === "beauty" ? " · HYGIEIA" : ""}</p>
        <h3 className="mt-0.5 font-serif text-lg text-charcoal group-hover:text-olive-dark">{b.name}</h3>
        <p className="mt-1 line-clamp-2 text-sm text-charcoal/80">{b.tagline ?? b.description}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {b.city && <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden />{b.city}</span>}
          {b.reviews > 0 && <span className="inline-flex items-center gap-1"><Star size={12} aria-hidden />{b.rating.toFixed(1)} ({b.reviews})</span>}
          {b.minPrice > 0 && <span>From {peso(b.minPrice / 100)}</span>}
        </p>
      </div>
    </Link>
  );
}
