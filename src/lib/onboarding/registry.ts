import type { Availability, CategoryId, DayHours, OfferItem, Weekday } from "./types";

/**
 * Config-driven category registry. Adding an industry = adding an entry here; no new routes, steps or forks.
 * `fields` lists which OfferItem fields the "What do you offer?" step shows; `labels` re-words the shared form.
 */
export type ItemField = "name" | "price" | "priceMode" | "description" | "photo" | "duration" | "prepTime" | "quantity" | "available" | "employees";

export type CategoryConfig = {
  id: CategoryId;
  name: string;
  tagline: string;
  examples: string;
  icon: "sparkles" | "utensils" | "shopping-bag" | "wrench";
  businessTypes: string[];
  offer: {
    heading: string; singular: string; plural: string; nameLabel: string; namePlaceholder: string;
    fields: ItemField[]; availableLabel?: string; photoLabel: string;
  };
  /** Which operating modes the availability step offers and defaults to. */
  modes: { appointments: boolean; orders: boolean; pickup: boolean; defaultAppointments: boolean; defaultOrders: boolean };
  /** Industry tools switched on for the business account once approved. Informational; resolved by the platform later. */
  tools: string[];
};

export const CATEGORIES: CategoryConfig[] = [
  {
    id: "beauty", name: "Beauty", icon: "sparkles",
    tagline: "Salons, studios and independent artists.",
    examples: "Nail salons, hair salons, barbers, lash artists, estheticians",
    businessTypes: ["Nail salon", "Hair salon", "Barbershop", "Lash studio", "Esthetician / skincare", "Makeup artist", "Spa & massage", "Other beauty business"],
    offer: { heading: "Your services", singular: "service", plural: "services", nameLabel: "Service name", namePlaceholder: "e.g. Gel manicure", fields: ["name", "price", "duration", "description", "photo", "employees"], photoLabel: "Service photo" },
    modes: { appointments: true, orders: false, pickup: false, defaultAppointments: true, defaultOrders: false },
    tools: ["HYGIEIA online booking", "Portfolio & inspiration gallery", "Staff calendars", "Client history"],
  },
  {
    id: "food", name: "Food & Drink", icon: "utensils",
    tagline: "Places people eat, sip and order from.",
    examples: "Restaurants, cafés, bakeries, juice shops",
    businessTypes: ["Restaurant", "Café", "Bakery", "Juice & smoothie shop", "Food stall / kiosk", "Catering", "Other food business"],
    offer: { heading: "Your menu", singular: "menu item", plural: "menu items", nameLabel: "Menu item", namePlaceholder: "e.g. Spanish latte", fields: ["name", "price", "description", "photo", "prepTime", "available"], availableLabel: "Available today", photoLabel: "Food photo" },
    modes: { appointments: false, orders: true, pickup: true, defaultAppointments: false, defaultOrders: true },
    tools: ["Menu management", "Online ordering", "Pickup scheduling"],
  },
  {
    id: "shopping", name: "Shopping", icon: "shopping-bag",
    tagline: "Stores selling products to local customers.",
    examples: "Grocery, clothing, electronics, florists",
    businessTypes: ["Grocery", "Clothing & accessories", "Electronics", "Florist", "Home & gifts", "Other retailer"],
    offer: { heading: "Your products", singular: "product", plural: "products", nameLabel: "Product name", namePlaceholder: "e.g. Linen tote bag", fields: ["name", "price", "description", "photo", "quantity", "available"], availableLabel: "Available for pickup", photoLabel: "Product image" },
    modes: { appointments: false, orders: true, pickup: true, defaultAppointments: false, defaultOrders: true },
    tools: ["Product catalog", "Collections", "Inventory counts", "Pickup orders"],
  },
  {
    id: "services", name: "Services", icon: "wrench",
    tagline: "Trades and professionals who come to you or fix things.",
    examples: "Automotive, cleaning, home maintenance, repair",
    businessTypes: ["Automotive", "Cleaning", "Home maintenance", "Repair", "Moving & delivery", "Other service business"],
    offer: { heading: "Your services", singular: "service", plural: "services", nameLabel: "Service name", namePlaceholder: "e.g. Aircon cleaning", fields: ["name", "price", "priceMode", "description", "duration", "photo", "available"], availableLabel: "Currently available", photoLabel: "Service photos" },
    modes: { appointments: true, orders: false, pickup: false, defaultAppointments: true, defaultOrders: false },
    tools: ["Service listings", "Appointment & quote requests", "Job scheduling"],
  },
];

export const getCategory = (id: CategoryId | null) => CATEGORIES.find((c) => c.id === id) ?? null;

export const STEPS = [
  { n: 1, label: "Category" }, { n: 2, label: "Business" }, { n: 3, label: "Offerings" }, { n: 4, label: "Availability" },
] as const;

export const TIME_ZONES = ["Asia/Manila", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney", "America/Los_Angeles", "America/New_York", "Europe/London"];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `i_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

export const blankItem = (): OfferItem => ({
  id: newId(), name: "", price: "", priceMode: "fixed", description: "", photo: null, duration: "", prepTime: "", quantity: "", available: true, employees: "",
});

export const defaultHours = (): DayHours[] =>
  ([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((day) => ({ day, open: day !== 0, opens: "09:00", closes: "18:00" }));

export const defaultAvailability = (cat: CategoryConfig | null): Availability => ({
  timeZone: "Asia/Manila", hours: defaultHours(),
  acceptsAppointments: cat?.modes.defaultAppointments ?? true, acceptsOrders: cat?.modes.defaultOrders ?? false,
  pickupAvailable: cat?.modes.pickup ?? false, prepMinutes: "20", bookingLeadHours: "2",
});
