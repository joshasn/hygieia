/** Pure after-appointment logic (no network, no storage) so it can be unit-tested. Import-free on purpose. */
type Prefs<E extends string = string> = { styles: string[]; options: Record<string, string | string[]>; expectation: E | null; notes: string | null };
type StyleLike = { categories: string[]; colors: string[]; styles: string[]; attributes: Record<string, Record<string, string | string[]>>; use_for_personalization: boolean };

export const canBookAgain = (status: string) => status === "completed";
export const canReview = (status: string, hasReview: boolean) => status === "completed" && !hasReview;
/** What was actually paid for a finished appointment; falls back to the booked price when no payment was recorded online. */
export const pricePaid = (b: { paid_minor: number; price_minor: number | null }) => (b.paid_minor > 0 ? b.paid_minor : b.price_minor ?? 0);

/** Starting point for a repeat booking: the customer's own earlier choices, editable. Photos are never copied; they must be attached again with fresh consent. */
export function bookAgainDraft<E extends string>(p: Prefs<E> | null) {
  return { styles: p?.styles ?? [], options: p?.options ?? {}, expectation: (p?.expectation ?? null) as E | null, notes: p?.notes ?? "" };
}

/** Adds the details of a finished look to My Style without removing anything the customer already saved. */
export function mergeLook(s: StyleLike | null, category: string, p: Prefs | null, maxStyles = 20): StyleLike {
  const base: StyleLike = s ?? { categories: [], colors: [], styles: [], attributes: {}, use_for_personalization: true };
  const categories = base.categories.includes(category) ? base.categories : [...base.categories, category];
  const styles = [...new Set([...base.styles, ...(p?.styles ?? [])])].slice(0, maxStyles);
  const attributes = { ...base.attributes };
  if (p && Object.keys(p.options).length) attributes[category] = { ...p.options, ...(attributes[category] ?? {}) };
  return { ...base, categories, styles, attributes };
}
