import { defaultAvailability, getCategory, newId } from "./registry";
import type { CategoryId, OfferItem, OnboardingDraft } from "./types";

/** Demo data only (fictional businesses) so the flow can be shown end to end. Loaded by the "Load sample business" button. */
type Sample = { businessType: string; name: string; address: string; phone: string; email: string; description: string; items: Partial<OfferItem>[]; hours?: [string, string] };

const SAMPLES: Record<CategoryId, Sample> = {
  beauty: {
    businessType: "Nail salon", name: "Lumière Nail Studio", address: "12 Jupiter St, Bel-Air, Makati City", phone: "+63 917 123 4567", email: "hello@lumiere.example",
    description: "A calm, modern nail studio offering gel manicures, extensions and custom nail art by appointment.",
    items: [
      { name: "Gel manicure", price: "650", duration: "60", description: "Long-wear gel colour with cuticle care.", employees: "Ana, Mika" },
      { name: "Soft gel extensions", price: "1500", duration: "120", description: "Natural-looking extensions, shaped to your preference.", employees: "Mika" },
      { name: "Signature nail art", price: "300", duration: "30", description: "Hand-painted designs, priced per set.", employees: "Ana" },
    ],
  },
  food: {
    businessType: "Café", name: "Casa Luna Café", address: "45 Session Rd, Baguio City", phone: "+63 918 222 3344", email: "orders@casaluna.example",
    description: "Neighbourhood café serving specialty coffee, pastries and light lunches, made fresh each morning.", hours: ["07:00", "20:00"],
    items: [
      { name: "Spanish latte", price: "165", prepTime: "5", description: "Double espresso with sweetened milk." },
      { name: "Ube cheese pandesal (6 pcs)", price: "120", prepTime: "10", description: "Baked every morning." },
      { name: "Chicken pesto panini", price: "245", prepTime: "15", description: "Grilled chicken, basil pesto, mozzarella." },
    ],
  },
  shopping: {
    businessType: "Florist", name: "Petal & Stem Florist", address: "8 Maginhawa St, Quezon City", phone: "+63 919 555 0101", email: "shop@petalstem.example",
    description: "Locally sourced bouquets and arrangements for everyday moments, with same-day pickup.", hours: ["09:00", "19:00"],
    items: [
      { name: "Seasonal bouquet", price: "950", quantity: "12", description: "A mix of the freshest blooms this week." },
      { name: "Single-stem rose", price: "90", quantity: "60", description: "Long-stem, wrapped." },
      { name: "Potted succulent", price: "220", quantity: "25", description: "In a hand-glazed ceramic pot." },
    ],
  },
  services: {
    businessType: "Cleaning", name: "BrightHome Cleaning", address: "27 Katipunan Ave, Quezon City", phone: "+63 920 777 8899", email: "book@brighthome.example",
    description: "Reliable home and condo cleaning with trained, background-checked staff and eco-friendly supplies.",
    items: [
      { name: "Standard home cleaning", price: "1800", duration: "180", description: "Up to 60 sqm, all rooms." },
      { name: "Deep cleaning", price: "3500", duration: "300", description: "Includes appliances, grout and windows." },
      { name: "Post-renovation cleanup", priceMode: "quote", duration: "480", description: "Pricing depends on site size and condition." },
    ],
  },
};

/** Returns a complete, valid draft for the category (defaults to Beauty). Keeps the current step. */
export function sampleDraft(base: OnboardingDraft, category: CategoryId | null): OnboardingDraft {
  const id = category ?? "beauty"; const s = SAMPLES[id]; const cat = getCategory(id)!;
  const availability = defaultAvailability(cat);
  if (s.hours) availability.hours = availability.hours.map((h) => ({ ...h, open: true, opens: s.hours![0], closes: s.hours![1] }));
  return {
    ...base, category: id, businessType: s.businessType, availability,
    info: { name: s.name, address: s.address, phone: s.phone, email: s.email, description: s.description, logo: null, cover: null },
    items: s.items.map((p) => ({ id: newId(), name: "", price: "", priceMode: "fixed", description: "", photo: null, duration: "", prepTime: "", quantity: "", available: true, employees: "", ...p })),
  };
}
