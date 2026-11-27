import { Select, TextInput } from "@/components/ui/Form";
import { Button } from "@/components/ui/Button";
import { CATEGORIES } from "@/config/site";
import { PREVIEW_CITIES } from "@/config/locale";

/** Plain GET form → works without JS and produces shareable URLs. */
export function SearchBar({ values = {}, action = "/discover" }: { values?: Record<string, string | undefined>; action?: string }) {
  return (
    <form action={action} method="get" role="search" className="grid gap-px bg-line border border-line md:grid-cols-[1.4fr_1fr_1fr_auto]">
      <TextInput name="q" defaultValue={values.q} placeholder="Search a business or service" aria-label="Search" className="!border-0" />
      <Select name="category" defaultValue={values.category ?? ""} aria-label="Category" className="!border-0">
        <option value="">All categories</option>
        {CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
      </Select>
      <Select name="city" defaultValue={values.city ?? ""} aria-label="City" className="!border-0">
        <option value="">Anywhere in PH</option>
        {PREVIEW_CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
      </Select>
      <Button type="submit" className="md:px-10">Search</Button>
    </form>
  );
}
