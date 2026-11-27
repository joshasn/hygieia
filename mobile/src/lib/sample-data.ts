/**
 * ⚠️ SAMPLE DATA — UI PREVIEW ONLY.
 * These are fictional listings used to design the marketplace layout. They are NOT real
 * businesses, are NOT verified, and cannot be booked. Replace with Supabase queries in Phase 2.
 */
import type { CategorySlug } from "../config/site";

export type SampleService = { name: string; priceMinor: number; minutes: number };
export type SampleBusiness = {
  slug: string; name: string; category: CategorySlug; city: string; barangay: string;
  tier: 1 | 2 | 3; rating: number; reviews: number; availableToday: boolean;
  tagline: string; about: string; services: SampleService[];
  inspiration: { category: string; styles: string[] }[];
  sample: true;
};

const p = (pesos: number) => pesos * 100;

export const SAMPLE_BUSINESSES: SampleBusiness[] = [
  { slug: "sample-kuko-studio", name: "Kuko Studio (sample)", category: "nails", city: "Quezon City", barangay: "Brgy. Teachers Village", tier: 1, rating: 4.8, reviews: 126, availableToday: true,
    tagline: "Independent nail artist · gel & hand-painted art", about: "Sample profile. A solo nail artist working from a home studio, focused on clean gel manicures and detailed hand-painted art.",
    services: [{ name: "Gel manicure", priceMinor: p(450), minutes: 60 }, { name: "Nail art (per set)", priceMinor: p(300), minutes: 45 }, { name: "Soft gel extensions", priceMinor: p(1200), minutes: 120 }],
    inspiration: [{ category: "Minimal", styles: ["Milky French", "Chrome tips"] }, { category: "Statement", styles: ["Hand-painted florals"] }], sample: true },
  { slug: "sample-maison-lumiere", name: "Maison Lumière (sample)", category: "hair", city: "Makati", barangay: "Brgy. Poblacion", tier: 3, rating: 4.9, reviews: 342, availableToday: false,
    tagline: "Premium colour & cutting salon", about: "Sample profile. A multi-stylist premium salon specialising in colour correction, balayage and precision cuts.",
    services: [{ name: "Signature cut & style", priceMinor: p(2800), minutes: 75 }, { name: "Balayage", priceMinor: p(9500), minutes: 240 }, { name: "Keratin treatment", priceMinor: p(6500), minutes: 150 }],
    inspiration: [{ category: "Colour", styles: ["Soft balayage", "Ash brown", "Copper gloss"] }, { category: "Cuts", styles: ["Italian bob", "Layered shag"] }], sample: true },
  { slug: "sample-hibla-lash-bar", name: "Hibla Lash Bar (sample)", category: "lashes", city: "Taguig", barangay: "Brgy. Fort Bonifacio", tier: 2, rating: 4.7, reviews: 208, availableToday: true,
    tagline: "Natural-looking lash extensions", about: "Sample profile. A small lash studio offering classic, hybrid and volume sets with a natural finish.",
    services: [{ name: "Classic set", priceMinor: p(1100), minutes: 90 }, { name: "Hybrid set", priceMinor: p(1500), minutes: 105 }, { name: "Lash lift", priceMinor: p(900), minutes: 60 }],
    inspiration: [{ category: "Sets", styles: ["Wispy hybrid", "Doll eye", "Natural classic"] }], sample: true },
  { slug: "sample-barbero-ph", name: "Barbero Co. (sample)", category: "barbers", city: "Cebu City", barangay: "Brgy. Lahug", tier: 1, rating: 4.6, reviews: 89, availableToday: true,
    tagline: "Fades, tapers and hot-towel shaves", about: "Sample profile. A neighbourhood barbershop with walk-in friendly pricing and skilled fades.",
    services: [{ name: "Haircut", priceMinor: p(250), minutes: 30 }, { name: "Skin fade", priceMinor: p(350), minutes: 40 }, { name: "Hot-towel shave", priceMinor: p(300), minutes: 30 }],
    inspiration: [{ category: "Fades", styles: ["Low taper", "Mid skin fade"] }], sample: true },
  { slug: "sample-aura-skin-atelier", name: "Aura Skin Atelier (sample)", category: "esthetics", city: "Makati", barangay: "Brgy. Salcedo Village", tier: 3, rating: 4.9, reviews: 154, availableToday: false,
    tagline: "Clinical-grade facials and skin programmes", about: "Sample profile. A premium skin studio offering consultation-led facials and medical-grade peels.",
    services: [{ name: "Signature facial", priceMinor: p(3200), minutes: 75 }, { name: "Hydrafacial", priceMinor: p(4500), minutes: 60 }, { name: "Full-face waxing", priceMinor: p(900), minutes: 20 }],
    inspiration: [{ category: "Skin goals", styles: ["Glass skin", "Acne recovery"] }], sample: true },
  { slug: "sample-brow-and-co", name: "Brow & Co. (sample)", category: "other", city: "Davao City", barangay: "Brgy. Poblacion District", tier: 2, rating: 4.5, reviews: 63, availableToday: true,
    tagline: "Brows, makeup and event glam", about: "Sample profile. Brow shaping, microblading touch-ups and makeup for events.",
    services: [{ name: "Brow shaping", priceMinor: p(350), minutes: 30 }, { name: "Event makeup", priceMinor: p(2500), minutes: 90 }],
    inspiration: [{ category: "Brows", styles: ["Soft arch", "Feathered"] }], sample: true },
];

export const getSampleBusiness = (slug: string) => SAMPLE_BUSINESSES.find((b) => b.slug === slug);

export const minPrice = (b: SampleBusiness) => Math.min(...b.services.map((s) => s.priceMinor));

export const SAMPLE_REVIEWS = [
  { author: "Sample reviewer", rating: 5, body: "Sample review text to preview the layout. Real reviews come from verified bookings." },
  { author: "Sample reviewer", rating: 4, body: "Another placeholder review. Reviews will only be accepted from customers who completed an appointment." },
];

export const POPULAR_SERVICES = ["Gel manicure", "Classic lash set", "Balayage", "Skin fade", "Signature facial", "Brow shaping"];
