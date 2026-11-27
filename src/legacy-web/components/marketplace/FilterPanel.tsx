import { Select } from "@/components/ui/Form";
import { Button, ButtonLink } from "@/components/ui/Button";
import { CATEGORIES } from "@/config/site";
import { PREVIEW_CITIES } from "@/config/locale";

export type DiscoverParams = { q?: string; category?: string; city?: string; maxPrice?: string; minRating?: string; today?: string; sort?: string };

export function FilterPanel({ v }: { v: DiscoverParams }) {
  return (
    <form method="get" action="/discover" className="space-y-6">
      {v.q && <input type="hidden" name="q" value={v.q} />}
      <div>
        <p className="eyebrow mb-2">Category</p>
        <Select name="category" defaultValue={v.category ?? ""}>
          <option value="">All</option>
          {CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </Select>
      </div>
      <div>
        <p className="eyebrow mb-2">Location</p>
        <Select name="city" defaultValue={v.city ?? ""}>
          <option value="">Anywhere</option>
          {PREVIEW_CITIES.map((c) => <option key={c}>{c}</option>)}
        </Select>
      </div>
      <div>
        <p className="eyebrow mb-2">Starting price</p>
        <Select name="maxPrice" defaultValue={v.maxPrice ?? ""}>
          <option value="">Any budget</option>
          <option value="50000">Up to ₱500</option>
          <option value="100000">Up to ₱1,000</option>
          <option value="300000">Up to ₱3,000</option>
        </Select>
      </div>
      <div>
        <p className="eyebrow mb-2">Rating</p>
        <Select name="minRating" defaultValue={v.minRating ?? ""}>
          <option value="">Any</option><option value="4">4.0+</option><option value="4.5">4.5+</option><option value="4.8">4.8+</option>
        </Select>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" name="today" value="1" defaultChecked={v.today === "1"} className="size-4 accent-[#9a5b45]" /> Available today
      </label>
      <div>
        <p className="eyebrow mb-2">Sort</p>
        <Select name="sort" defaultValue={v.sort ?? ""}>
          <option value="">Name (A–Z)</option><option value="rating">Highest rated</option>
          <option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option>
        </Select>
      </div>
      <div className="flex gap-3"><Button type="submit" className="flex-1">Apply</Button><ButtonLink href="/discover" variant="secondary">Reset</ButtonLink></div>
    </form>
  );
}
