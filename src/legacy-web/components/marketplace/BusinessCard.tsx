import Link from "next/link";
import { ImageSlot } from "@/components/ui/ImageSlot";
import { formatPHP } from "@/config/locale";
import { CATEGORIES } from "@/config/site";
import { minPrice, type SampleBusiness } from "@/lib/sample-data";

export function BusinessCard({ b, seed = 0 }: { b: SampleBusiness; seed?: number }) {
  const cat = CATEGORIES.find((c) => c.slug === b.category)?.name;
  return (
    <Link href={`/b/${b.slug}`} className="group block">
      <ImageSlot alt={`${b.name} portfolio`} seed={seed} ratio="aspect-[4/5]" label="Sample photo" className="group-hover:opacity-90 transition-opacity" />
      <div className="pt-4 flex justify-between gap-4">
        <div className="min-w-0">
          <h3 className="display text-xl truncate">{b.name}</h3>
          <p className="text-sm text-stone">{cat} · {b.city}</p>
        </div>
        <p className="text-sm whitespace-nowrap">★ {b.rating.toFixed(1)} <span className="text-stone">({b.reviews})</span></p>
      </div>
      <p className="mt-1 text-sm text-stone">From {formatPHP(minPrice(b))}{b.availableToday && <span className="ml-3 text-sage">Available today</span>}</p>
      <p className="mt-2 eyebrow !text-[0.65rem]">Sample listing</p>
    </Link>
  );
}
