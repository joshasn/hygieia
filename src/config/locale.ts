/**
 * Single source of truth for Philippine localisation.
 * Never hardcode "₱", "Asia/Manila" or phone formats elsewhere — import from here.
 */
export const LOCALE = {
  country: "PH",
  countryName: "Philippines",
  currency: "PHP",
  currencySymbol: "₱",
  timezone: "Asia/Manila",
  defaultLanguage: "en",
  /** Architecture-ready: add "fil" messages and flip this on when translations exist. */
  supportedLanguages: ["en"] as const,
  futureLanguages: ["fil"] as const,
  phoneCountryCode: "+63",
} as const;

/** Money is stored as integer centavos (price_minor) in the database. */
export function formatPHP(minor: number, opts: { compact?: boolean } = {}): string {
  const major = minor / 100;
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: LOCALE.currency,
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
    notation: opts.compact ? "compact" : "standard",
  }).format(major);
}

export function formatDateTimeManila(date: Date | string, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: LOCALE.timezone,
    dateStyle: "medium",
    timeStyle: "short",
    ...opts,
  }).format(typeof date === "string" ? new Date(date) : date);
}

/**
 * Normalise Philippine mobile numbers to E.164 (+639XXXXXXXXX).
 * Accepts 09171234567, 9171234567, 639171234567, +63 917 123 4567.
 * Returns null when it isn't a valid PH mobile number.
 */
export function normalizePHMobile(input: string): string | null {
  const digits = input.replace(/[^\d]/g, "");
  let national: string | null = null;
  if (/^09\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^9\d{9}$/.test(digits)) national = digits;
  else if (/^639\d{9}$/.test(digits)) national = digits.slice(2);
  return national ? `${LOCALE.phoneCountryCode}${national}` : null;
}

/** +639171234567 → "+63 917 123 4567" */
export function formatPHMobile(e164: string): string {
  const m = /^\+63(9\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `+63 ${m[1]} ${m[2]} ${m[3]}` : e164;
}

/** Philippine address structure used by profiles and businesses. */
export type PHAddress = {
  region: string;
  province: string;
  city_municipality: string;
  barangay: string;
  street_address?: string;
};

/**
 * Starter list for UI previews. The full PSGC (Philippine Standard Geographic Code)
 * dataset should be loaded into a table or fetched from a PSGC API in Phase 2.
 */
export const PREVIEW_CITIES = [
  "Makati", "Taguig", "Quezon City", "Manila", "Pasig", "Mandaluyong",
  "Cebu City", "Davao City", "Iloilo City", "Baguio",
] as const;
