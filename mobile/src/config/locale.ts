/** Philippine localisation — mirrors the web app's src/config/locale.ts. */
export const LOCALE = { country: "PH", currency: "PHP", currencySymbol: "₱", timezone: "Asia/Manila", defaultLanguage: "en" } as const;

/** Money is integer centavos. Manual formatting avoids relying on Intl support in the JS engine. */
export function formatPHP(minor: number): string {
  const major = minor / 100;
  const [i, d] = major.toFixed(Number.isInteger(major) ? 0 : 2).split(".");
  return `${LOCALE.currencySymbol}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${d ? "." + d : ""}`;
}

export function normalizePHMobile(input: string): string | null {
  const digits = input.replace(/[^\d]/g, "");
  if (/^09\d{9}$/.test(digits)) return `+63${digits.slice(1)}`;
  if (/^9\d{9}$/.test(digits)) return `+63${digits}`;
  if (/^639\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

export const PREVIEW_CITIES = ["Makati","Taguig","Quezon City","Manila","Pasig","Mandaluyong","Cebu City","Davao City","Iloilo City","Baguio"] as const;
