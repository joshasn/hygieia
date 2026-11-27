import { supabase, supabaseConfigured } from "./supabase";
import { SAMPLE_BUSINESSES, SAMPLE_REVIEWS, type SampleBusiness } from "./sample-data";
import { manilaToISO, manilaWeekday } from "../config/locale";

/** Where the data on screen came from — lets the UI be honest about sample vs real. */
export type Source = "live" | "sample";

export type Listing = {
  id: string; slug: string; name: string; tagline: string | null; city: string | null; barangay: string | null;
  categorySlugs: string[]; minPriceMinor: number; rating: number; reviewCount: number; verified: boolean; coverUrl: string | null;
  sample: boolean;
};
export type Service = { id: string; name: string; description: string | null; price_minor: number; duration_minutes: number };
export type Hours = { weekday: number; opens: string | null; closes: string | null; is_closed: boolean };
export type Review = { rating: number; body: string | null; created_at?: string };
export type BusinessDetail = {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; city: string | null; barangay: string | null;
  coverUrl: string | null; verified: boolean; services: Service[]; portfolio: string[]; reviews: Review[]; hours: Hours[]; sample: boolean;
};

// PGRST205/42P01 = tables not migrated yet. Fall back to clearly-labelled samples so the app stays usable.
const schemaMissing = (e: { code?: string } | null) => !!e && (e.code === "PGRST205" || e.code === "42P01" || e.code === "PGRST200");

const fromSample = (b: SampleBusiness): Listing => ({
  id: b.slug, slug: b.slug, name: b.name, tagline: b.tagline, city: b.city, barangay: b.barangay, categorySlugs: [b.category],
  minPriceMinor: Math.min(...b.services.map((s) => s.priceMinor)), rating: b.rating, reviewCount: b.reviews, verified: false, coverUrl: null, sample: true,
});

export async function fetchListings(): Promise<{ source: Source; items: Listing[]; error?: string }> {
  if (!supabaseConfigured) return { source: "sample", items: SAMPLE_BUSINESSES.map(fromSample) };
  const { data, error } = await supabase.from("business_listings").select("*").order("name");
  if (schemaMissing(error)) return { source: "sample", items: SAMPLE_BUSINESSES.map(fromSample) };
  if (error) return { source: "live", items: [], error: error.message };
  return {
    source: "live",
    items: (data ?? []).map((r: any) => ({
      id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, city: r.city_municipality, barangay: r.barangay,
      categorySlugs: r.category_slugs ?? [], minPriceMinor: r.min_price_minor ?? 0, rating: Number(r.avg_rating ?? 0),
      reviewCount: Number(r.review_count ?? 0), verified: !!r.is_verified, coverUrl: r.cover_image_url, sample: false,
    })),
  };
}

export async function fetchBusiness(slug: string): Promise<{ source: Source; business: BusinessDetail | null }> {
  const sample = SAMPLE_BUSINESSES.find((b) => b.slug === slug);
  if (sample) {
    return { source: "sample", business: {
      id: sample.slug, slug, name: sample.name, tagline: sample.tagline, description: sample.about, city: sample.city, barangay: sample.barangay, coverUrl: null, verified: false,
      services: sample.services.map((s, i) => ({ id: `${slug}-${i}`, name: s.name, description: null, price_minor: s.priceMinor, duration_minutes: s.minutes })),
      portfolio: [], reviews: SAMPLE_REVIEWS.map((r) => ({ rating: r.rating, body: r.body })), hours: [], sample: true } };
  }
  const { data: b, error } = await supabase.from("businesses").select("id, slug, name, tagline, description, city_municipality, barangay, cover_image_url, is_verified").eq("slug", slug).eq("is_published", true).maybeSingle();
  if (error || !b) return { source: "live", business: null };
  const [services, portfolio, reviews, hours] = await Promise.all([
    supabase.from("services").select("id, name, description, price_minor, duration_minutes").eq("business_id", b.id).eq("is_active", true).order("price_minor"),
    supabase.from("portfolios").select("image_url").eq("business_id", b.id).order("sort_order"),
    supabase.from("reviews").select("rating, body, created_at").eq("business_id", b.id).order("created_at", { ascending: false }).limit(20),
    supabase.from("business_hours").select("weekday, opens, closes, is_closed").eq("business_id", b.id),
  ]);
  return { source: "live", business: {
    id: b.id, slug: b.slug, name: b.name, tagline: b.tagline, description: b.description, city: b.city_municipality, barangay: b.barangay,
    coverUrl: b.cover_image_url, verified: b.is_verified, services: (services.data ?? []) as Service[], portfolio: (portfolio.data ?? []).map((p: any) => p.image_url),
    reviews: (reviews.data ?? []) as Review[], hours: (hours.data ?? []) as Hours[], sample: false } };
}

// ───────────── booking ─────────────
/** Free start times (HH:MM, Manila) for a service on a date, from opening hours minus confirmed bookings. */
export async function fetchSlots(business: BusinessDetail, service: Service, dateYMD: string): Promise<string[]> {
  const h = business.hours.find((x) => x.weekday === manilaWeekday(dateYMD));
  if (!h || h.is_closed || !h.opens || !h.closes) return [];
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const dayStart = manilaToISO(dateYMD, "00:00");
  const dayEnd = new Date(new Date(dayStart).getTime() + 86400000).toISOString();
  const { data } = await supabase.rpc("get_busy_slots", { p_business: business.id, p_from: dayStart, p_to: dayEnd });
  const busy = ((data ?? []) as { starts_at: string; ends_at: string }[]).map((b) => [new Date(b.starts_at).getTime(), new Date(b.ends_at).getTime()]);
  const out: string[] = [];
  for (let m = toMin(h.opens); m + service.duration_minutes <= toMin(h.closes); m += 30) {
    const hm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const s = new Date(manilaToISO(dateYMD, hm)).getTime();
    const e = s + service.duration_minutes * 60000;
    if (s > Date.now() && !busy.some(([bs, be]) => s < be && e > bs)) out.push(hm);
  }
  return out;
}

/** Creates a *request* (status 'requested'). The business must confirm — nothing is confirmed here. */
export async function requestBooking(args: { businessId: string; serviceId: string; userId: string; dateYMD: string; timeHM: string; notes?: string }) {
  const starts = manilaToISO(args.dateYMD, args.timeHM);
  const { error } = await supabase.from("appointments").insert({
    business_id: args.businessId, service_id: args.serviceId, customer_user_id: args.userId,
    starts_at: starts, ends_at: starts, // ends_at is recomputed by the database trigger
    status: "requested", notes: args.notes || null,
  });
  return error ? { error: error.message.includes("no longer available") ? "That time was just taken. Please pick another." : "Couldn't send your request. Please try again." } : { ok: true as const };
}

export type MyBooking = { id: string; starts_at: string; status: string; business: { name: string; slug: string } | null; service: { name: string; price_minor: number } | null };
export async function fetchMyBookings(userId: string): Promise<MyBooking[]> {
  const { data } = await supabase.from("appointments").select("id, starts_at, status, business:businesses(name, slug), service:services(name, price_minor)")
    .eq("customer_user_id", userId).order("starts_at", { ascending: false });
  return (data ?? []) as unknown as MyBooking[];
}
export const cancelMyBooking = (id: string) => supabase.from("appointments").update({ status: "cancelled" }).eq("id", id);

// ───────────── favorites ─────────────
export async function fetchFavoriteIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from("favorites").select("business_id").eq("user_id", userId);
  return new Set((data ?? []).map((r: any) => r.business_id));
}
export async function setFavorite(userId: string, businessId: string, on: boolean) {
  return on ? supabase.from("favorites").upsert({ user_id: userId, business_id: businessId }) : supabase.from("favorites").delete().eq("user_id", userId).eq("business_id", businessId);
}

// ───────────── business workspace ─────────────
export async function createWorkspace(name: string, slug: string) {
  const { data, error } = await supabase.rpc("create_business_workspace", { p_name: name, p_slug: slug });
  if (error) return { error: error.code === "23505" ? "That address is taken." : "Couldn't create the workspace." };
  return { id: data as string };
}
export type BizAppointment = { id: string; starts_at: string; status: string; notes: string | null; service: { name: string } | null; customer: { full_name: string | null; phone: string | null } | null };
export async function fetchBusinessAppointments(businessId: string): Promise<BizAppointment[]> {
  const [appts, people] = await Promise.all([
    supabase.from("appointments").select("id, starts_at, status, notes, service:services(name)")
      .eq("business_id", businessId).gte("starts_at", new Date(Date.now() - 86400000).toISOString()).order("starts_at"),
    supabase.rpc("get_appointment_customers", { p_business: businessId }),
  ]);
  const byId = new Map(((people.data ?? []) as any[]).map((p) => [p.appointment_id, { full_name: p.full_name, phone: p.phone }]));
  return ((appts.data ?? []) as any[]).map((a) => ({ ...a, customer: byId.get(a.id) ?? null }));
}
export const setAppointmentStatus = (id: string, status: "confirmed" | "cancelled" | "completed" | "no_show") =>
  supabase.from("appointments").update({ status }).eq("id", id);

export async function fetchBusinessServices(businessId: string): Promise<(Service & { is_active: boolean })[]> {
  const { data } = await supabase.from("services").select("id, name, description, price_minor, duration_minutes, is_active").eq("business_id", businessId).order("created_at");
  return (data ?? []) as any;
}
export const addService = (businessId: string, s: { name: string; price_minor: number; duration_minutes: number }) =>
  supabase.from("services").insert({ business_id: businessId, ...s });
export const toggleService = (id: string, is_active: boolean) => supabase.from("services").update({ is_active }).eq("id", id);

export async function fetchBusinessInfo(businessId: string) {
  const { data } = await supabase.from("businesses").select("id, name, tagline, description, city_municipality, barangay, is_published").eq("id", businessId).maybeSingle();
  return data as null | { id: string; name: string; tagline: string | null; description: string | null; city_municipality: string | null; barangay: string | null; is_published: boolean };
}
export const updateBusinessInfo = (id: string, patch: Record<string, unknown>) => supabase.from("businesses").update(patch).eq("id", id);

export async function saveHours(businessId: string, rows: Hours[]) {
  return supabase.from("business_hours").upsert(rows.map((r) => ({ business_id: businessId, ...r })));
}
export async function fetchHours(businessId: string): Promise<Hours[]> {
  const { data } = await supabase.from("business_hours").select("weekday, opens, closes, is_closed").eq("business_id", businessId);
  return (data ?? []) as Hours[];
}
