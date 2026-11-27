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

// ───── Asia/Manila time helpers (UTC+8, no DST) — independent of the phone's own timezone ─────
const PH_OFFSET_MS = 8 * 3600 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-01" + "14:30" (Manila local) → ISO instant. */
export function manilaToISO(dateYMD: string, timeHM: string): string {
  return new Date(`${dateYMD}T${timeHM}:00+08:00`).toISOString();
}
/** Today's date (or +n days) as Manila-local YYYY-MM-DD. */
export function manilaDate(offsetDays = 0): string {
  const d = new Date(Date.now() + PH_OFFSET_MS + offsetDays * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export function manilaWeekday(dateYMD: string): number {
  return new Date(new Date(`${dateYMD}T00:00:00+08:00`).getTime() + PH_OFFSET_MS).getUTCDay();
}
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatManilaDay(dateYMD: string): string {
  const d = new Date(new Date(`${dateYMD}T00:00:00+08:00`).getTime() + PH_OFFSET_MS);
  return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
export function formatManilaDateTime(iso: string): string {
  const d = new Date(new Date(iso).getTime() + PH_OFFSET_MS);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}
export function formatHM(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}
