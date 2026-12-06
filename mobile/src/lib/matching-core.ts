// Pure helpers for professional matching (no imports, so they can be unit-tested with plain `node --test`).

export type Reason = "similar_look" | "similar_style" | "matching_category" | "relevant_portfolio" | "offers_service";
/** Plain labels. Deliberately modest: none of these promise a result. */
export const REASON_LABEL: Record<Reason, string> = {
  similar_look: "Similar look", similar_style: "Similar style", matching_category: "Matching category",
  relevant_portfolio: "Relevant portfolio", offers_service: "Offers this service",
};
/** Most informative first, unknown reasons dropped. */
const ORDER: Reason[] = ["similar_look", "similar_style", "relevant_portfolio", "offers_service", "matching_category"];
export function reasonLabels(reasons: string[], max = 4): string[] {
  return ORDER.filter((r) => reasons.includes(r)).slice(0, max).map((r) => REASON_LABEL[r]);
}

/** Keywords from an AI Studio design's own settings (colours, style, shape and so on) for portfolio matching. Max 8, lower-case, de-duplicated. */
export function termsFromPreferences(p: { shape?: string; length?: string; colors?: string[]; style?: string; aesthetic?: string; occasion?: string } | null | undefined): string[] {
  if (!p) return [];
  const raw = [p.style, p.shape, p.aesthetic, ...(p.colors ?? [])].filter((x): x is string => !!x && x.trim().length > 1);
  return [...new Set(raw.map((x) => x.trim().toLowerCase()))].slice(0, 8);
}

/** Cheapest first, as the database orders them; this only formats. */
export const durationLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
