// Home / discovery configuration. No imports on purpose, so it can be unit-tested with plain `node --test`.
// Add a category here (and nowhere else) to get a shortcut card and its style filters on the home screen.

export type HomeCategory = { slug: string; name: string; /** slug of the matching business category (for finding professionals) */ businessSlug: string; styles: StyleFilter[] };
export type StyleFilter = { label: string; /** words matched against a post's title, style, tags, service and category */ term: string };

export const HOME_CATEGORIES: HomeCategory[] = [
  { slug: "nails", name: "Nails", businessSlug: "nails", styles: [
    { label: "Minimal", term: "minimal" }, { label: "Chrome", term: "chrome" }, { label: "French", term: "french" },
    { label: "Korean Inspired", term: "korean" }, { label: "Cat Eye", term: "cat eye" }, { label: "Aesthetic", term: "aesthetic" }] },
  { slug: "hair", name: "Hair", businessSlug: "hair", styles: [
    { label: "Balayage", term: "balayage" }, { label: "Korean Inspired", term: "korean" }, { label: "Layered", term: "layer" },
    { label: "Bob", term: "bob" }, { label: "Blonde", term: "blonde" }, { label: "Natural", term: "natural" }] },
  { slug: "lashes", name: "Lashes", businessSlug: "lashes", styles: [
    { label: "Classic", term: "classic" }, { label: "Hybrid", term: "hybrid" }, { label: "Volume", term: "volume" },
    { label: "Wispy", term: "wispy" }, { label: "Cat Eye", term: "cat eye" }, { label: "Doll Eye", term: "doll" }] },
  { slug: "tattoos", name: "Tattoos", businessSlug: "tattoos", styles: [
    { label: "Fine Line", term: "fine line" }, { label: "Minimal", term: "minimal" }, { label: "Traditional", term: "traditional" },
    { label: "Blackwork", term: "blackwork" }, { label: "Realism", term: "realism" }] },
];

export const categoryBySlug = (slug: string | null | undefined) => HOME_CATEGORIES.find((c) => c.slug === slug);

/** Style filters for the selected category; with no category, the styles shared by the most categories first. */
export function stylesFor(slug: string | null | undefined): StyleFilter[] {
  const cat = categoryBySlug(slug);
  if (cat) return cat.styles;
  const seen = new Map<string, StyleFilter & { n: number }>();
  for (const c of HOME_CATEGORIES) for (const s of c.styles) { const k = s.term; const cur = seen.get(k); seen.set(k, cur ? { ...cur, n: cur.n + 1 } : { ...s, n: 1 }); }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 8).map(({ label, term }) => ({ label, term }));
}

/** The business category used to find professionals for an inspiration post's category (top-level or child slug such as "nails-chrome-nails"). */
const BUSINESS_FOR_TOP: Record<string, string> = { nails: "nails", lashes: "lashes", hair: "hair", tattoos: "tattoos", barbers: "barbers", brows: "esthetics", "beauty-and-skin": "esthetics" };
export function businessCategoryFor(postCategorySlug: string | null | undefined): string | null {
  if (!postCategorySlug) return null;
  const top = Object.keys(BUSINESS_FOR_TOP).find((k) => postCategorySlug === k || postCategorySlug.startsWith(`${k}-`));
  return top ? BUSINESS_FOR_TOP[top] : null;
}

/** Orders items so categories the customer already cares about come first. Stable: everything else keeps its order. */
export function personalizeOrder<T extends { categorySlugs: string[] }>(items: T[], preferred: string[]): T[] {
  if (!preferred.length) return items;
  const score = (i: T) => i.categorySlugs.some((s) => preferred.includes(s)) ? 0 : 1;
  return items.map((it, idx) => ({ it, idx })).sort((a, b) => score(a.it) - score(b.it) || a.idx - b.idx).map((x) => x.it);
}

/** Most frequent first, at most `n`. */
export function topCategories(slugs: string[], n = 3): string[] {
  const m = new Map<string, number>(); for (const s of slugs) m.set(s, (m.get(s) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([s]) => s);
}

/** A visitor's search text, matched to a home category by name (so "tattoo" jumps to the Tattoos shortcut). */
export function matchCategory(q: string): HomeCategory | undefined {
  const t = q.trim().toLowerCase(); if (t.length < 3) return undefined;
  return HOME_CATEGORIES.find((c) => c.name.toLowerCase().startsWith(t) || t.startsWith(c.name.toLowerCase().replace(/s$/, "")));
}

/**
 * Explore tab categories, in display order. `slug` is the platform inspiration category; `label` overrides its database name.
 * Only categories that exist in the database are shown, so adding one there (or here) is enough.
 */
export type ExploreCategory = { slug: string; label: string; styles: StyleFilter[] };
export const EXPLORE_CATEGORIES: ExploreCategory[] = [
  ...HOME_CATEGORIES.map((c) => ({ slug: c.slug, label: c.name, styles: c.styles })),
  { slug: "barbers", label: "Barbers", styles: [{ label: "Fade", term: "fade" }, { label: "Taper", term: "taper" }, { label: "Classic", term: "classic" }, { label: "Crop", term: "crop" }, { label: "Beard", term: "beard" }] },
  { slug: "beauty-and-skin", label: "Esthetics", styles: [{ label: "Glow", term: "glow" }, { label: "Facial", term: "facial" }, { label: "Makeup", term: "makeup" }, { label: "Waxing", term: "wax" }] },
];
/** Style chips for the selected Explore category; none for "For You" or an unknown category. */
export const exploreStyles = (slug: string | null | undefined): StyleFilter[] => EXPLORE_CATEGORIES.find((c) => c.slug === slug)?.styles ?? [];
/** Order and rename the database's top-level categories for the Explore chips. Unlisted ones follow in their own order. */
export function exploreOrder<T extends { slug: string; name: string }>(tops: T[]): { slug: string; label: string }[] {
  const listed = EXPLORE_CATEGORIES.map((c) => ({ c, t: tops.find((x) => x.slug === c.slug) })).filter((x) => x.t).map((x) => ({ slug: x.c.slug, label: x.c.label }));
  const rest = tops.filter((t) => !EXPLORE_CATEGORIES.some((c) => c.slug === t.slug)).map((t) => ({ slug: t.slug, label: t.name }));
  return [...listed, ...rest];
}
