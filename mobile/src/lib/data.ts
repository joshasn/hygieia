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
  const { data, error } = await supabase.from("business_listings").select("*").eq("vertical", "beauty").order("name");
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

// ───────────── instant booking (all decisions are made by the database) ─────────────
export type Slot = { slot_start: string; staff_id: string | null; staff_name: string | null };
export type StaffMember = { id: string; display_name: string };
export type BookingSettings = {
  business_id: string; instant_booking_enabled: boolean; bookings_paused: boolean; min_notice_minutes: number; max_advance_days: number;
  slot_interval_minutes: number; default_buffer_before_minutes: number; default_buffer_after_minutes: number;
  deposit_type: "none" | "fixed" | "percentage" | "full"; deposit_value: number; hold_minutes: number;
  allow_customer_cancellation: boolean; cancellation_window_hours: number; early_cancel_refund: "full" | "none"; late_cancel_refund: "full" | "none";
  allow_customer_reschedule: boolean; reschedule_window_hours: number;
};
export type BookingResult = {
  ok: boolean; reason?: string; alternatives?: Slot[];
  appointment_id?: string; reference?: string; status?: string; starts_at?: string; requires_payment?: boolean; amount_due_minor?: number;
  hold_expires_at?: string | null; payment_status?: string;
};

export const BOOKING_REASONS: Record<string, string> = {
  conflict: "That time was just booked by someone else.", bookings_paused: "This business has paused online bookings for now.",
  instant_booking_disabled: "This business isn't taking online bookings right now.", business_unavailable: "This business isn't available.",
  too_soon: "That's too soon — the business needs more notice.", too_far: "That's further ahead than this business takes bookings.",
  outside_hours: "That time is outside working hours.", break: "That professional is on a break then.", blocked: "That time isn't available (day off or holiday).",
  staff_not_eligible: "That professional doesn't offer this service.", staff_required: "Please choose a professional.", not_aligned: "Please pick one of the listed times.",
  invalid_service: "That service is no longer available.", no_staff: "No professional is available for this service.",
};

export async function fetchAvailableSlots(businessId: string, serviceId: string, dateYMD: string, staffId?: string | null): Promise<Slot[]> {
  const { data, error } = await supabase.rpc("get_available_slots", { p_business: businessId, p_service: serviceId, p_date: dateYMD, p_staff: staffId ?? null });
  if (error) return [];
  return (data ?? []) as Slot[];
}
export async function fetchStaff(businessId: string): Promise<StaffMember[]> {
  const { data } = await supabase.from("staff_members").select("id, display_name").eq("business_id", businessId).eq("is_active", true).order("sort_order");
  return (data ?? []) as StaffMember[];
}
/** service_id → staff ids that can do it (absent = everyone). Display only; the database enforces eligibility. */
export async function fetchServiceStaff(serviceIds: string[]): Promise<Record<string, string[]>> {
  if (serviceIds.length === 0) return {};
  const { data } = await supabase.from("service_staff").select("service_id, staff_id").in("service_id", serviceIds);
  const out: Record<string, string[]> = {};
  (data ?? []).forEach((r: any) => { (out[r.service_id] ||= []).push(r.staff_id); });
  return out;
}
export async function fetchBookingSettings(businessId: string): Promise<BookingSettings | null> {
  const { data } = await supabase.from("booking_settings").select("*").eq("business_id", businessId).maybeSingle();
  return (data as BookingSettings) ?? null;
}

/** The ONLY way to book. A retry with the same idempotencyKey can never create a second booking. */
export async function createBooking(a: { businessId: string; serviceId: string; staffId: string | null; startISO: string; idempotencyKey: string; notes?: string }): Promise<BookingResult> {
  const { data, error } = await supabase.rpc("create_booking", { p_business: a.businessId, p_service: a.serviceId, p_staff: a.staffId, p_start: a.startISO, p_idempotency_key: a.idempotencyKey, p_notes: a.notes ?? null });
  if (error) return { ok: false, reason: "error" };
  return data as BookingResult;
}
export async function cancelBooking(id: string, reason?: string): Promise<{ ok: true; status: string; refund_due_minor: number; payment_status: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc("cancel_booking", { p_id: id, p_reason: reason ?? null });
  return error ? { ok: false, error: error.message } : (data as any);
}
export async function rescheduleBooking(id: string, startISO: string, staffId?: string | null): Promise<BookingResult & { error?: string }> {
  const { data, error } = await supabase.rpc("reschedule_booking", { p_id: id, p_new_start: startISO, p_new_staff: staffId ?? null });
  return error ? { ok: false, error: error.message } : (data as BookingResult);
}
export const setBookingOutcome = (id: string, outcome: "completed" | "no_show") => supabase.rpc("mark_appointment", { p_id: id, p_action: outcome });

/** Starts hosted checkout (GCash / Maya / card) for a pending-payment booking. Confirmation only ever comes from the verified webhook. */
export async function startCheckout(appointmentId: string): Promise<{ url: string } | { error: string }> {
  const base = process.env.EXPO_PUBLIC_API_URL;
  if (!base) return { error: "payments_not_configured" };
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { error: "unauthorized" };
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/payments/checkout`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ appointment_id: appointmentId }) });
    const j = await res.json().catch(() => ({}));
    return res.ok && j.checkout_url ? { url: j.checkout_url } : { error: j.error ?? "provider_error" };
  } catch { return { error: "network" }; }
}

export type BookingStatus = "pending_payment" | "confirmed" | "completed" | "cancelled_by_customer" | "cancelled_by_business" | "no_show" | "refunded" | "expired";
export type Booking = {
  id: string; reference: string; status: BookingStatus; starts_at: string; ends_at: string; payment_status: string; price_minor: number | null; deposit_minor: number; paid_minor: number;
  refund_due_minor: number; hold_expires_at: string | null; rescheduled_count: number; business_id: string; service_id: string | null; staff_id: string | null; notes: string | null;
  business: { name: string; slug: string; logo_url: string | null; cover_image_url: string | null; phone: string | null; email: string | null; barangay: string | null; city_municipality: string | null } | null;
  service: { name: string; duration_minutes: number } | null; staff: { display_name: string } | null;
};
const BOOKING_SELECT = "id, reference, status, starts_at, ends_at, payment_status, price_minor, deposit_minor, paid_minor, refund_due_minor, hold_expires_at, rescheduled_count, business_id, service_id, staff_id, notes, business:businesses(name, slug, logo_url, cover_image_url, phone, email, barangay, city_municipality), service:services(name, duration_minutes), staff:staff_members(display_name)";
/** Exact address of a business you've booked with (shared after booking, whatever the public map setting). */
export async function fetchBookingLocation(appointmentId: string): Promise<{ latitude: number | null; longitude: number | null; address: string | null } | null> {
  const { data } = await supabase.rpc("booking_location", { p_appointment: appointmentId });
  return ((data as any[] | null)?.[0] as { latitude: number | null; longitude: number | null; address: string | null }) ?? null;
}
export async function fetchBooking(id: string): Promise<Booking | null> {
  const { data } = await supabase.from("appointments").select(BOOKING_SELECT).eq("id", id).maybeSingle();
  return (data as unknown as Booking) ?? null;
}
export async function fetchMyBookings(userId: string): Promise<Booking[]> {
  const { data } = await supabase.from("appointments").select(BOOKING_SELECT).eq("customer_user_id", userId).order("starts_at", { ascending: false });
  return (data ?? []) as unknown as Booking[];
}

// ───────────── favorites ─────────────
export async function fetchFavoriteIds(userId: string): Promise<Set<string>> {
  const { data } = await supabase.from("favorites").select("business_id").eq("user_id", userId);
  return new Set((data ?? []).map((r: any) => r.business_id));
}
export async function setFavorite(userId: string, businessId: string, on: boolean) {
  return on ? supabase.from("favorites").upsert({ user_id: userId, business_id: businessId }) : supabase.from("favorites").delete().eq("user_id", userId).eq("business_id", businessId);
}

// ───────────── business workspace (access requires an approved application; enforced by RLS) ─────────────
export type BizAppointment = {
  id: string; reference: string; starts_at: string; ends_at: string; status: BookingStatus; payment_status: string; price_minor: number | null; deposit_minor: number; paid_minor: number;
  notes: string | null; staff_id: string | null; service: { name: string } | null; staff: { display_name: string } | null; customer: { full_name: string | null; phone: string | null } | null;
};
/** Appointments overlapping [fromISO, toISO). RLS decides what the caller may see (owners/managers: all; staff: their own). */
export async function fetchBusinessAppointments(businessId: string, fromISO: string, toISO: string): Promise<BizAppointment[]> {
  const [appts, people] = await Promise.all([
    supabase.from("appointments").select("id, reference, starts_at, ends_at, status, payment_status, price_minor, deposit_minor, paid_minor, notes, staff_id, service:services(name), staff:staff_members(display_name)")
      .eq("business_id", businessId).gte("starts_at", fromISO).lt("starts_at", toISO).order("starts_at"),
    supabase.rpc("get_appointment_customers", { p_business: businessId }),
  ]);
  const byId = new Map(((people.data ?? []) as any[]).map((p) => [p.appointment_id, { full_name: p.full_name, phone: p.phone }]));
  return ((appts.data ?? []) as any[]).map((a) => ({ ...a, customer: byId.get(a.id) ?? null }));
}
export async function fetchBusinessStats(businessId: string, fromISO: string, toISO: string) {
  const { data } = await supabase.from("appointments").select("status, paid_minor, price_minor").eq("business_id", businessId).gte("starts_at", fromISO).lt("starts_at", toISO);
  const rows = (data ?? []) as { status: string; paid_minor: number; price_minor: number | null }[];
  const live = rows.filter((r) => ["confirmed", "completed", "pending_payment"].includes(r.status));
  return { total: live.length, confirmed: rows.filter((r) => r.status === "confirmed").length, completed: rows.filter((r) => r.status === "completed").length,
    cancelled: rows.filter((r) => r.status.startsWith("cancelled")).length, noShow: rows.filter((r) => r.status === "no_show").length, depositsMinor: rows.reduce((a, r) => a + (r.paid_minor ?? 0), 0) };
}

// owner controls
export const updateBookingSettings = (businessId: string, patch: Partial<BookingSettings>) => supabase.from("booking_settings").update(patch).eq("business_id", businessId);
export async function fetchAllStaff(businessId: string) {
  const { data } = await supabase.from("staff_members").select("id, display_name, is_active").eq("business_id", businessId).is("removed_at", null).order("sort_order");
  return (data ?? []) as { id: string; display_name: string; is_active: boolean }[];
}
export const addStaffMember = (businessId: string, name: string) => supabase.from("staff_members").insert({ business_id: businessId, display_name: name });
export const setStaffActive = (id: string, is_active: boolean) => supabase.from("staff_members").update({ is_active }).eq("id", id);
export async function fetchStaffSchedule(staffId: string): Promise<Hours[]> {
  const { data } = await supabase.from("staff_schedules").select("weekday, opens, closes, is_off").eq("staff_id", staffId);
  return ((data ?? []) as any[]).map((r) => ({ weekday: r.weekday, opens: r.opens?.slice(0, 5) ?? null, closes: r.closes?.slice(0, 5) ?? null, is_closed: r.is_off }));
}
export async function saveStaffSchedule(staffId: string, rows: Hours[] | null) {
  await supabase.from("staff_schedules").delete().eq("staff_id", staffId);
  if (!rows) return { error: null };
  return supabase.from("staff_schedules").insert(rows.map((r) => ({ staff_id: staffId, weekday: r.weekday, opens: r.is_closed ? null : r.opens, closes: r.is_closed ? null : r.closes, is_off: r.is_closed })));
}
export async function fetchBlockedDates(businessId: string) {
  const { data } = await supabase.from("blocked_dates").select("id, starts_at, ends_at, reason, staff_id").eq("business_id", businessId).gte("ends_at", new Date().toISOString()).order("starts_at");
  return (data ?? []) as { id: string; starts_at: string; ends_at: string; reason: string | null; staff_id: string | null }[];
}
export const addBlockedDate = (businessId: string, startISO: string, endISO: string, reason: string | null, staffId: string | null) =>
  supabase.from("blocked_dates").insert({ business_id: businessId, starts_at: startISO, ends_at: endISO, reason, staff_id: staffId });
export const removeBlockedDate = (id: string) => supabase.from("blocked_dates").delete().eq("id", id);

export async function fetchBusinessServices(businessId: string): Promise<(Service & { is_active: boolean })[]> {
  const { data } = await supabase.from("services").select("id, name, description, price_minor, duration_minutes, is_active").eq("business_id", businessId).order("created_at");
  return (data ?? []) as any;
}
export const addService = (businessId: string, s: { name: string; price_minor: number; duration_minutes: number }) =>
  supabase.from("services").insert({ business_id: businessId, ...s });
/** Removes a service. If any booking ever used it, it is switched off instead so booking history keeps its name. */
export async function removeService(id: string): Promise<{ error: string | null; archived: boolean }> {
  const used = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("service_id", id);
  if (used.error) return { error: used.error.message, archived: false };
  if ((used.count ?? 0) > 0) {
    const r = await supabase.from("services").update({ is_active: false }).eq("id", id);
    return { error: r.error?.message ?? null, archived: true };
  }
  const r = await supabase.from("services").delete().eq("id", id);
  return { error: r.error?.message ?? null, archived: false };
}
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

// ───────────── multi-staff: workspaces, team, invitations, time off, appointments ─────────────
export type Role = "owner" | "manager" | "staff";
export type WorkspaceInfo = { business_id: string; name: string; slug: string; status: string; is_published: boolean; role: Role; permissions: string[]; staff_id: string | null };
/** One row per business this account works at, with its role and permissions there. The database decides; the UI only reflects it. */
export async function fetchMyWorkspaces(): Promise<WorkspaceInfo[]> {
  const { data } = await supabase.rpc("my_workspaces");
  return (data ?? []) as WorkspaceInfo[];
}
export type MyInvitation = { id: string; business_id: string; business_name: string; role: Role; invitee_name: string | null; expires_at: string };
export async function fetchMyInvitations(): Promise<MyInvitation[]> {
  const { data } = await supabase.rpc("my_invitations");
  return (data ?? []) as MyInvitation[];
}
export const acceptInvitation = (id: string) => supabase.rpc("accept_invitation", { p_id: id });

export type TeamMember = { user_id: string; full_name: string | null; email: string; role: Role; permissions: string[]; staff_id: string | null; staff_name: string | null; is_active: boolean };
export async function fetchTeam(businessId: string): Promise<TeamMember[]> {
  const { data } = await supabase.rpc("list_team", { p_business: businessId });
  return (data ?? []) as TeamMember[];
}
export async function fetchPendingInvitations(businessId: string) {
  const { data } = await supabase.from("business_invitations").select("id, email, role, invitee_name, invitee_phone, expires_at, permissions").eq("business_id", businessId).eq("status", "pending").order("created_at", { ascending: false });
  return (data ?? []) as { id: string; email: string; role: Role; invitee_name: string | null; invitee_phone: string | null; expires_at: string; permissions: string[] }[];
}
export async function inviteStaff(a: { businessId: string; name: string; email: string; phone: string; role: "manager" | "staff"; permissions: string[]; serviceIds: string[]; professional: boolean }) {
  const { data, error } = await supabase.rpc("invite_staff_member", { p_business: a.businessId, p_name: a.name, p_email: a.email, p_phone: a.phone || null, p_role: a.role, p_permissions: a.permissions, p_service_ids: a.serviceIds, p_is_professional: a.professional });
  return error ? { error: error.message.replace(/^.*?:\s*/, "") } : { id: data as string };
}
export const revokeInvitation = (id: string) => supabase.rpc("revoke_invitation", { p_id: id });
export const setMemberAccess = (businessId: string, userId: string, role: "manager" | "staff", permissions: string[]) => supabase.rpc("set_member_access", { p_business: businessId, p_user: userId, p_role: role, p_permissions: permissions });
export const removeMemberAccess = (businessId: string, userId: string, reassignTo?: string | null) => supabase.rpc("remove_member_access", { p_business: businessId, p_user: userId, p_reassign_to: reassignTo ?? null });
export const requestToLeave = (businessId: string, message?: string) => supabase.rpc("request_to_leave", { p_business: businessId, p_message: message ?? null });
export async function fetchStaffServiceIds(staffId: string): Promise<string[]> {
  const { data } = await supabase.from("service_staff").select("service_id").eq("staff_id", staffId);
  return (data ?? []).map((r: any) => r.service_id);
}
export async function setStaffServices(staffId: string, serviceIds: string[]) {
  await supabase.from("service_staff").delete().eq("staff_id", staffId);
  if (serviceIds.length === 0) return { error: null };
  return supabase.from("service_staff").insert(serviceIds.map((service_id) => ({ service_id, staff_id: staffId })));
}

export type TimeOff = { id: string; staff_id: string; starts_at: string; ends_at: string; reason: string | null; status: "pending" | "approved" | "rejected" | "cancelled"; review_note: string | null; requested_by: string; staff?: { display_name: string } | null };
export async function fetchTimeOff(businessId: string, onlyPending = false): Promise<TimeOff[]> {
  let q = supabase.from("staff_time_off_requests").select("id, staff_id, starts_at, ends_at, reason, status, review_note, requested_by, staff:staff_members(display_name)").eq("business_id", businessId).order("starts_at", { ascending: false }).limit(50);
  if (onlyPending) q = q.eq("status", "pending");
  const { data } = await q;
  return (data ?? []) as unknown as TimeOff[];
}
export const requestTimeOff = (businessId: string, startISO: string, endISO: string, reason: string) => supabase.rpc("request_time_off", { p_business: businessId, p_start: startISO, p_end: endISO, p_reason: reason || null });
export const reviewTimeOff = (id: string, approve: boolean, note?: string) => supabase.rpc("review_time_off", { p_id: id, p_approve: approve, p_note: note ?? null });
export const cancelTimeOff = (id: string) => supabase.rpc("cancel_time_off", { p_id: id });

export const markAppointment = (id: string, action: "arrived" | "in_progress" | "completed" | "no_show") => supabase.rpc("mark_appointment", { p_id: id, p_action: action });
export const addInternalNote = (id: string, body: string) => supabase.rpc("add_internal_note", { p_id: id, p_body: body });
export const requestAppointmentChange = (id: string, kind: string, message: string) => supabase.rpc("request_appointment_change", { p_id: id, p_kind: kind, p_message: message });
export const reassignAppointment = (id: string, staffId: string) => supabase.rpc("reassign_appointment", { p_id: id, p_new_staff: staffId });
export const postAnnouncement = (businessId: string, title: string, body: string) => supabase.rpc("post_announcement", { p_business: businessId, p_title: title, p_body: body });
export async function fetchInternalNotes(appointmentId: string) {
  const { data } = await supabase.from("appointment_internal_notes").select("id, body, created_at").eq("appointment_id", appointmentId).order("created_at", { ascending: false });
  return (data ?? []) as { id: string; body: string; created_at: string }[];
}
export async function fetchFinancials(businessId: string, fromISO: string, toISO: string) {
  const { data, error } = await supabase.rpc("business_financials", { p_business: businessId, p_from: fromISO, p_to: toISO });
  return error ? null : (data as { bookings: number; deposits_minor: number; booked_value_minor: number; completed_value_minor: number });
}

export type StaffProfile = { staff_id: string; bio: string | null; specialties: string[]; photo_url: string | null };
export async function fetchStaffProfile(staffId: string): Promise<StaffProfile> {
  const { data } = await supabase.from("staff_profiles").select("staff_id, bio, specialties, photo_url").eq("staff_id", staffId).maybeSingle();
  return (data as StaffProfile) ?? { staff_id: staffId, bio: null, specialties: [], photo_url: null };
}
export const saveStaffProfile = (p: StaffProfile) => supabase.from("staff_profiles").upsert({ staff_id: p.staff_id, bio: p.bio, specialties: p.specialties, photo_url: p.photo_url });
export async function fetchMyServices(staffId: string) {
  const { data } = await supabase.from("service_staff").select("service:services(id, name, price_minor, duration_minutes, is_active)").eq("staff_id", staffId);
  return ((data ?? []) as any[]).map((r) => r.service).filter((s) => s && s.is_active) as { id: string; name: string; price_minor: number; duration_minutes: number }[];
}
export async function fetchMyWeeklyHours(staffId: string): Promise<Hours[]> { return fetchStaffSchedule(staffId); }
export async function fetchMyBlocked(businessId: string) {
  const { data } = await supabase.from("blocked_dates").select("id, starts_at, ends_at, reason, staff_id").eq("business_id", businessId).gte("ends_at", new Date().toISOString()).order("starts_at");
  return (data ?? []) as { id: string; starts_at: string; ends_at: string; reason: string | null; staff_id: string | null }[];
}
export async function fetchMyBreaks(staffId: string) {
  const { data } = await supabase.from("staff_breaks").select("id, weekday, starts, ends").eq("staff_id", staffId).order("weekday");
  return (data ?? []) as { id: string; weekday: number; starts: string; ends: string }[];
}
export const PERMISSION_LABELS: Record<string, string> = {
  view_all_appointments: "See all appointments", manage_appointments: "Manage all bookings", cancel_bookings: "Cancel bookings", manage_staff_schedules: "Manage employee schedules",
  approve_time_off: "Approve time off", view_customer_contact: "See customer contact details", view_operational_analytics: "See operational analytics", view_financials: "See revenue & financials",
  manage_services: "Manage services & prices", manage_portfolio: "Manage portfolio", manage_business_settings: "Manage business settings", manage_staff: "Manage employees & invitations", mark_appointments: "Mark arrived / completed / no-show",
};

/** Professionals with no app account (can't sign in) — e.g. added by the owner or invited but not yet accepted. */
export async function fetchUnlinkedProfessionals(businessId: string) {
  const { data } = await supabase.from("staff_members").select("id, display_name, is_active").eq("business_id", businessId).is("user_id", null).is("removed_at", null).order("display_name");
  return (data ?? []) as { id: string; display_name: string; is_active: boolean }[];
}
/** Professionals who were removed (history is kept, so they stay on past bookings). */
export async function fetchFormerProfessionals(businessId: string) {
  const { data } = await supabase.from("staff_members").select("id, display_name, removed_at").eq("business_id", businessId).not("removed_at", "is", null).order("removed_at", { ascending: false });
  return (data ?? []) as { id: string; display_name: string; removed_at: string }[];
}
/** Removes a professional but keeps all history. Upcoming bookings must be handed to a colleague (reassignTo). */
export const removeProfessional = (staffId: string, reassignTo?: string | null) => supabase.rpc("remove_professional", { p_staff: staffId, p_reassign_to: reassignTo ?? null });

// ───────────── staff removal workflow ─────────────
export type Candidate = { staff_id: string; name: string };
export type RemovalItem = {
  appointment_id: string; reference: string; starts_at: string; ends_at: string; status: string; service: string | null; customer: string | null;
  payment_status: string; paid_minor: number; deposit_minor: number; in_progress: boolean; candidates: Candidate[];
};
export type RemovalPreview = {
  staff: { id: string; name: string; user_id: string | null; role: string | null; is_active: boolean; removed: boolean };
  services: string[]; services_all: boolean; upcoming: RemovalItem[];
  counts: { upcoming: number; in_progress: number; reassignable: number; needs_attention: number };
  next_appointment: string | null; pending_time_off: number; open_change_requests: number; pending_invitations: number; other_active_staff: number;
};
export type PlanItem = { appointment_id: string; action: "reassign" | "cancel"; to_staff?: string };
export async function fetchRemovalPreview(businessId: string, staffId: string): Promise<{ preview?: RemovalPreview; error?: string }> {
  const { data, error } = await supabase.rpc("staff_removal_preview", { p_business: businessId, p_staff: staffId });
  return error ? { error: error.message.replace(/^.*?:\s*/, "") } : { preview: data as RemovalPreview };
}
export const removeStaffMember = (businessId: string, staffId: string, mode: "finalize" | "deactivate_keep", plan: PlanItem[], reason?: string) =>
  supabase.rpc("remove_staff_member", { p_business: businessId, p_staff: staffId, p_mode: mode, p_plan: plan, p_reason: reason?.trim() || null });
export const resolveStaffAppointments = (businessId: string, staffId: string, plan: PlanItem[], reason?: string) =>
  supabase.rpc("resolve_staff_appointments", { p_business: businessId, p_staff: staffId, p_plan: plan, p_reason: reason?.trim() || null });
export const removeTeamMember = (businessId: string, userId: string, reason?: string) => supabase.rpc("remove_team_member", { p_business: businessId, p_user: userId, p_reason: reason ?? null });
export async function fetchOrphanedStaff(businessId: string) {
  const { data } = await supabase.rpc("staff_with_orphaned_appointments", { p_business: businessId });
  return (data ?? []) as { staff_id: string; staff_name: string; appointments: number; next_at: string | null }[];
}
export const PLAN_REASON_TEXT: Record<string, string> = {
  conflict: "the replacement is no longer free at that time", staff_not_eligible: "the replacement isn't qualified for that service", outside_hours: "that's outside the replacement's working hours",
  break: "the replacement is on a break then", blocked: "the replacement is off or the business is closed then", invalid_replacement: "the chosen replacement isn't available",
  not_eligible: "it can no longer be changed (already started, finished or cancelled)", not_active: "it is no longer an active booking", unknown_action: "no decision was made",
};
/** Parses the all-or-nothing failure raised by the database into readable lines. */
export function parsePlanFailure(message: string): { reference: string; why: string }[] | null {
  const i = message.indexOf("PLAN_FAILED:");
  if (i < 0) return null;
  try {
    return (JSON.parse(message.slice(i + "PLAN_FAILED:".length)) as { reference?: string; appointment_id?: string; reason: string }[])
      .map((f) => ({ reference: f.reference ?? String(f.appointment_id).slice(0, 8), why: PLAN_REASON_TEXT[f.reason] ?? f.reason }));
  } catch { return null; }
}

// ───────────── customer tabs: favorites + inspiration (real data only) ─────────────
export async function fetchFavoriteBusinesses(userId: string) {
  const { data } = await supabase.from("favorites").select("business:businesses(id, slug, name, city_municipality, cover_image_url, logo_url)").eq("user_id", userId).order("created_at", { ascending: false });
  return ((data ?? []) as any[]).map((r) => r.business).filter(Boolean) as { id: string; slug: string; name: string; city_municipality: string | null; cover_image_url: string | null; logo_url: string | null }[];
}
export type InspirationItem = { id: string; image_url: string; caption: string | null; business: { slug: string; name: string } | null; style: { name: string } | null; category: { name: string } | null };
/** Inspiration photos businesses have published. RLS only returns published, active businesses. */
export async function fetchInspiration(): Promise<InspirationItem[]> {
  const { data } = await supabase.from("inspiration_media").select("id, image_url, caption, business:businesses(slug, name), style:inspiration_styles(name), category:inspiration_categories(name)").order("created_at", { ascending: false }).limit(60);
  return (data ?? []) as unknown as InspirationItem[];
}
