export const SITE = { name: "HYGIEIA", tagline: "Beauty, booked beautifully." } as const;

export const CATEGORIES = [
  { slug: "nails", name: "Nails", blurb: "Gel, extensions, nail art" },
  { slug: "lashes", name: "Lashes", blurb: "Extensions, lifts, tints" },
  { slug: "hair", name: "Hair", blurb: "Cut, colour, treatments" },
  { slug: "barbers", name: "Barbers", blurb: "Cuts, fades, shaves" },
  { slug: "esthetics", name: "Esthetics", blurb: "Facials, waxing, skin" },
  { slug: "other", name: "Other beauty", blurb: "Brows, makeup, spa & more" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];
