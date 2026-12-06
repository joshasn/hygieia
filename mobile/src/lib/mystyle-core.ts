type Field = { key: string; label: string; multi?: boolean; choices: string[] };

/** Pure My Style logic (no network, no storage) so it can be unit-tested. Everything here is typed in by the customer; nothing is inferred. */
export type MyStyle = { categories: string[]; colors: string[]; styles: string[]; attributes: Record<string, Record<string, string | string[]>>; use_for_personalization: boolean };
export const emptyStyle = (): MyStyle => ({ categories: [], colors: [], styles: [], attributes: {}, use_for_personalization: true });
export const MY_STYLE_CATEGORIES = ["nails", "hair", "lashes", "tattoos", "barbers", "esthetics", "massage", "pet-grooming", "auto-detailing"] as const;
export const MAX_COLORS = 12, MAX_STYLES = 20;

/** Style details are taste, not health or body information: skin, sensitivity, concern and areas-to-avoid fields are never offered. */
const EXCLUDED = new Set(["skin", "concern", "sensitivity", "avoid", "temperament", "pet"]);
export const styleFields = <F extends Pick<Field, "key">>(fields: F[]): F[] => fields.filter((f) => !EXCLUDED.has(f.key));

export const toggle = (list: string[], v: string, max: number) => (list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v]);

/** Drops details for categories that are no longer chosen and empty values, so the database never sees them. */
export function cleanStyle(s: MyStyle): MyStyle {
  const attributes: MyStyle["attributes"] = {};
  for (const cat of s.categories) {
    const a = s.attributes[cat] ?? {}; const kept: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(a)) { if (Array.isArray(v) ? v.length > 0 : !!v) kept[k] = v; }
    if (Object.keys(kept).length) attributes[cat] = kept;
  }
  return { ...s, attributes };
}
export const styleHasContent = (s: MyStyle) => s.categories.length > 0 || s.colors.length > 0 || s.styles.length > 0;

/** Lower-case keywords for ranking and matching: favourite styles first, then colours, then chosen details. At most 8. Empty when the customer turned personalization off. */
export function styleTerms(s: MyStyle | null | undefined, max = 8): string[] {
  if (!s || !s.use_for_personalization) return [];
  const vals = Object.values(s.attributes).flatMap((a) => Object.values(a).flat());
  return [...new Set([...s.styles, ...s.colors, ...vals].map((x) => x.trim().toLowerCase()).filter((x) => x.length > 2))].slice(0, max);
}

/** Stable re-order: items whose text mentions more of the customer's terms come first. Never removes or adds anything. */
export function rankByTerms<T>(items: T[], text: (i: T) => string, terms: string[]): T[] {
  if (!terms.length) return items;
  const score = (i: T) => { const t = text(i).toLowerCase(); return terms.reduce((n, k) => n + (t.includes(k) ? 1 : 0), 0); };
  return items.map((it, idx) => ({ it, idx, s: score(it) })).sort((a, b) => b.s - a.s || a.idx - b.idx).map((x) => x.it);
}
