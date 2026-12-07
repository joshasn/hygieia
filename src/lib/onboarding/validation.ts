import { getCategory } from "./registry";
import type { Errors, OnboardingDraft } from "./types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ()\-]{7,20}$/;
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

export function validateStep(d: OnboardingDraft, step: number): Errors {
  const e: Errors = {};
  const cat = getCategory(d.category);
  if (step === 1) {
    if (!d.category) e.category = "Choose the category that fits your business best.";
    else if (!d.businessType) e.businessType = "Select your specific business type.";
  }
  if (step === 2) {
    const i = d.info;
    if (!i.name.trim()) e.name = "Enter your business name.";
    if (!i.address.trim()) e.address = "Enter your street address and city.";
    if (!i.phone.trim()) e.phone = "Enter a phone number."; else if (!PHONE.test(i.phone.trim())) e.phone = "Use digits, spaces, + ( ) or - only (7–20 characters).";
    if (!i.email.trim()) e.email = "Enter a contact email."; else if (!EMAIL.test(i.email.trim())) e.email = "Enter a valid email address.";
    if (i.description.trim().length < 20) e.description = "Write at least 20 characters so customers know what you do.";
    else if (i.description.length > 400) e.description = "Keep the description under 400 characters.";
  }
  if (step === 3 && cat) {
    if (d.items.length === 0) e.items = `Add at least one ${cat.offer.singular}.`;
    const f = cat.offer.fields;
    d.items.forEach((it, n) => {
      const k = (x: string) => `item.${n}.${x}`;
      if (!it.name.trim()) e[k("name")] = `Enter a ${cat.offer.nameLabel.toLowerCase()}.`;
      if (f.includes("price") && !(f.includes("priceMode") && it.priceMode === "quote")) {
        const p = num(it.price);
        if (Number.isNaN(p) || p < 0) e[k("price")] = f.includes("priceMode") ? "Enter a starting price." : "Enter a price (0 or more).";
      }
      if (f.includes("duration")) { const m = num(it.duration); if (!Number.isInteger(m) || m < 5 || m > 1440) e[k("duration")] = "Enter minutes (5–1440)."; }
      if (f.includes("prepTime")) { const m = num(it.prepTime); if (!Number.isInteger(m) || m < 0 || m > 480) e[k("prepTime")] = "Enter minutes (0–480)."; }
      if (f.includes("quantity")) { const m = num(it.quantity); if (!Number.isInteger(m) || m < 0) e[k("quantity")] = "Enter a whole number (0 or more)."; }
    });
  }
  if (step === 4) {
    const a = d.availability;
    if (cat?.modes.appointments && cat?.modes.orders && !a.acceptsAppointments && !a.acceptsOrders) e.modes = "Turn on appointments or orders.";
    if (!a.hours.some((h) => h.open)) e.hours = "Open at least one day.";
    a.hours.forEach((h) => { if (h.open && h.closes <= h.opens) e[`hours.${h.day}`] = "Closing time must be after opening time."; });
    if (a.acceptsOrders && !(num(a.prepMinutes) >= 0)) e.prepMinutes = "Enter preparation minutes.";
    if (a.acceptsAppointments && !(num(a.bookingLeadHours) >= 0)) e.bookingLeadHours = "Enter notice in hours.";
    if (cat && !a.acceptsAppointments && !a.acceptsOrders && !cat.modes.orders) e.modes = "Turn on appointments.";
  }
  return e;
}

/** Full-draft check used before Preview/Submit. Returns the first step that has errors, or null. */
export function firstInvalidStep(d: OnboardingDraft): number | null {
  for (const s of [1, 2, 3, 4]) if (Object.keys(validateStep(d, s)).length) return s;
  return null;
}
