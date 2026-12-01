/** Pure analytics over real appointment rows (same maths as the mobile app). Nothing is estimated or invented. */
export type ApptRow = { id: string; status: string; starts_at: string; ends_at: string; created_at: string; price_minor: number | null; paid_minor: number; customer_user_id: string | null; staff_id: string | null };
const DAY = 86400000, WEEK = 7 * DAY, PH = 8 * 3600000;
const phDay = (ms: number) => Math.floor((ms + PH) / DAY);
export function weekIndex(ms: number, now: number, weeks: number): number | null {
  const thisMonday = (phDay(now) - ((new Date(now + PH).getUTCDay() + 6) % 7)) * DAY - PH;
  const delta = Math.floor((ms - thisMonday) / WEEK);
  if (delta > 0) return null;
  const idx = weeks - 1 + delta;
  return idx >= 0 ? idx : null;
}
export function compute(rows: ApptRow[], now: number, weeks = 8) {
  const live = (s: string) => s === "confirmed" || s === "pending_payment";
  const isCancelled = (s: string) => s.startsWith("cancelled");
  const todayStart = phDay(now) * DAY - PH;
  const monthStart = (() => { const d = new Date(now + PH); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - PH; })();
  const t = (r: ApptRow) => new Date(r.starts_at).getTime();
  const today = rows.filter((r) => t(r) >= todayStart && t(r) < todayStart + DAY && (live(r.status) || r.status === "completed")).length;
  const upcoming = rows.filter((r) => live(r.status) && new Date(r.ends_at).getTime() >= now).length;
  const customers = new Set(rows.filter((r) => r.customer_user_id && r.status !== "expired").map((r) => r.customer_user_id)).size;
  const monthlyRevenue = rows.filter((r) => r.status === "completed" && t(r) >= monthStart && t(r) <= now).reduce((a, r) => a + (r.price_minor ?? 0), 0);
  const win = rows.filter((r) => t(r) >= now - 90 * DAY && t(r) <= now);
  const finished = win.filter((r) => r.status === "completed" || r.status === "no_show" || (r.status === "confirmed" && new Date(r.ends_at).getTime() < now));
  const completionRate = finished.length ? win.filter((r) => r.status === "completed").length / finished.length : null;
  const considered = win.filter((r) => r.status !== "expired" && r.status !== "pending_payment");
  const cancellationRate = considered.length ? win.filter((r) => isCancelled(r.status)).length / considered.length : null;
  const bookings = Array<number>(weeks).fill(0), revenue = Array<number>(weeks).fill(0), newCustomers = Array<number>(weeks).fill(0);
  rows.forEach((r) => { const i = weekIndex(t(r), now, weeks); if (i === null) return;
    if (!isCancelled(r.status) && r.status !== "expired") bookings[i] += 1; if (r.status === "completed") revenue[i] += r.price_minor ?? 0; });
  const first = new Map<string, number>();
  rows.forEach((r) => { if (r.customer_user_id && r.status !== "expired") { const c = new Date(r.created_at).getTime(); if (!first.has(r.customer_user_id) || c < first.get(r.customer_user_id)!) first.set(r.customer_user_id, c); } });
  first.forEach((ms) => { const i = weekIndex(ms, now, weeks); if (i !== null) newCustomers[i] += 1; });
  return { today, upcoming, customers, monthlyRevenue, completionRate, cancellationRate, bookings, revenue, newCustomers, hasData: rows.length > 0 };
}
