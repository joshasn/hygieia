export const SITE = {
  name: "HYGIEIA",
  tagline: "Beauty, booked beautifully.",
  description:
    "Discover and book Philippine beauty professionals — from independent artists to premium salons.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
} as const;

export const CATEGORIES = [
  { slug: "nails", name: "Nails", blurb: "Gel, extensions, nail art" },
  { slug: "lashes", name: "Lashes", blurb: "Extensions, lifts, tints" },
  { slug: "hair", name: "Hair", blurb: "Cut, colour, treatments" },
  { slug: "barbers", name: "Barbers", blurb: "Cuts, fades, shaves" },
  { slug: "esthetics", name: "Esthetics", blurb: "Facials, waxing, skin" },
  { slug: "other", name: "Other beauty", blurb: "Brows, makeup, spa & more" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];

export const MAIN_NAV = [
  { href: "/discover", label: "Discover" },
  { href: "/#categories", label: "Categories" },
  { href: "/#inspiration", label: "Inspiration" },
  { href: "/for-business", label: "For business" },
] as const;
