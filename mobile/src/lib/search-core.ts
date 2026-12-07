/** Pure search logic (no network, no storage) so it can be unit-tested. Import-free on purpose. */

/** Suggested searches shown before typing. They are prompts, not results: tapping one runs a real search. */
export const POPULAR_SEARCHES = ["Gel nails", "French manicure", "Hair balayage", "Lash extensions", "Fade haircut", "Fine line tattoo", "Nail salons", "Hair stylists"];

export const normalize = (q: string) => q.trim().replace(/\s+/g, " ");
const key = (q: string) => normalize(q).toLowerCase();

/** Recent searches: newest first, no duplicates (case-insensitive), at most `max`. Too-short text is ignored. */
export function addRecent(list: string[], q: string, max = 8): string[] {
  const t = normalize(q); if (t.length < 2) return list;
  return [t, ...list.filter((x) => key(x) !== key(t))].slice(0, max);
}

const GENERIC = new Set(["salon", "salons", "studio", "studios", "shop", "shops", "stylist", "stylists", "artist", "artists", "professional", "professionals", "near", "me", "in", "the", "a", "for"]);
const CATEGORY_WORDS: Record<string, string> = { nail: "nails", nails: "nails", manicure: "nails", pedicure: "nails", hair: "hair", haircut: "hair", lash: "lashes", lashes: "lashes", tattoo: "tattoos", tattoos: "tattoos" };

/**
 * Turns "nail salons" into a category search (nothing left to match as text) and leaves "gel nails" or "fine line tattoo" as text,
 * because forcing a category there would hide services that don't mention the category word.
 */
export function parseQuery(q: string): { text: string; category: string | null } {
  const words = normalize(q).toLowerCase().split(" ").filter(Boolean);
  const rest = words.filter((w) => !GENERIC.has(w));
  const cat = rest.map((w) => CATEGORY_WORDS[w]).find(Boolean) ?? null;
  if (cat && rest.every((w) => CATEGORY_WORDS[w] === cat)) return { text: "", category: cat };
  return { text: rest.join(" ") || normalize(q), category: null };
}

export type Suggestion = { kind: "service" | "business" | "professional" | "category" | "style"; label: string; query: string; hint?: string };

/** Ranks real names that start with, then contain, what was typed; each name once; at most `max`. */
export function buildSuggestions(q: string, pool: Suggestion[], max = 8): Suggestion[] {
  const t = key(q); if (t.length < 2) return [];
  const seen = new Set<string>(); const out: { s: Suggestion; r: number }[] = [];
  for (const s of pool) {
    const l = s.label.toLowerCase(); const i = l.indexOf(t); if (i < 0) continue;
    const k = `${s.kind}:${l}`; if (seen.has(k)) continue; seen.add(k);
    out.push({ s, r: (i === 0 ? 0 : l.includes(" " + t) ? 1 : 2) });
  }
  return out.sort((a, b) => a.r - b.r || a.s.label.length - b.s.label.length).slice(0, max).map((x) => x.s);
}
