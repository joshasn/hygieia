// On Vercel the production domain is provided automatically; NEXT_PUBLIC_SITE_URL overrides it (e.g. for a custom domain).
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;

export const SITE = {
  name: "HYGIEIA",
  tagline: "Your Beauty World, All in One App.",
  description:
    "HYGIEIA is the Philippine beauty app to discover beauty professionals, explore styles, book appointments, and grow your beauty business.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? vercelUrl ?? "http://localhost:3000",
  /** Fill these in when ready; empty values are simply not shown. */
  company: {
    legalName: process.env.NEXT_PUBLIC_COMPANY_NAME ?? "",
    address: process.env.NEXT_PUBLIC_COMPANY_ADDRESS ?? "",
    contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "",
  },
} as const;

export const MAIN_NAV = [
  { href: "/hygieia", label: "Home" },
  { href: "/discover", label: "Discover HYGIEIA" },
  { href: "/inspiration", label: "Inspiration" },
  { href: "/for-businesses", label: "For Businesses" },
  { href: "/about", label: "About" },
] as const;

export const CATEGORIES = [
  { slug: "nails", name: "Nails", blurb: "Gel, extensions, nail art" },
  { slug: "lashes", name: "Lashes", blurb: "Extensions, lifts, tints" },
  { slug: "hair", name: "Hair", blurb: "Cut, colour, treatments" },
  { slug: "barbers", name: "Barbers", blurb: "Cuts, fades, shaves" },
  { slug: "esthetics", name: "Esthetics", blurb: "Facials, waxing, skin" },
  { slug: "other", name: "Other beauty", blurb: "Brows, makeup, spa & more" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];
