import { supabase } from "./supabase";

/** UNIFAI marketplace data. Reads go through RLS-protected tables and the `business_listings` view; writes go through `place_order` and RLS-checked inserts. */
export type Vertical = "beauty" | "food" | "shopping" | "services";
export const VERTICALS: { id: Vertical; name: string; blurb: string; icon: "sparkles-outline" | "restaurant-outline" | "bag-handle-outline" | "construct-outline" }[] = [
  { id: "beauty", name: "Beauty", blurb: "Salons, studios and independent artists.", icon: "sparkles-outline" },
  { id: "food", name: "Food & Drink", blurb: "Places people eat, sip and order from.", icon: "restaurant-outline" },
  { id: "shopping", name: "Shopping", blurb: "Stores selling products to local customers.", icon: "bag-handle-outline" },
  { id: "services", name: "Services", blurb: "Trades and professionals who come to you or fix things.", icon: "construct-outline" },
];
export const verticalName = (v: string) => VERTICALS.find((x) => x.id === v)?.name ?? v;

export type UListing = { id: string; slug: string; name: string; tagline: string | null; description: string | null; city: string | null; cover: string | null; vertical: Vertical; minPriceMinor: number };
type ListingRow = { id: string; slug: string; name: string; tagline: string | null; description: string | null; city_municipality: string | null; cover_image_url: string | null; vertical: Vertical; min_price_minor: number | null };
const COLS = "id, slug, name, tagline, description, city_municipality, cover_image_url, vertical, min_price_minor";
const toListing = (r: ListingRow): UListing => ({ id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, description: r.description, city: r.city_municipality, cover: r.cover_image_url, vertical: r.vertical, minPriceMinor: Number(r.min_price_minor ?? 0) });

export async function fetchUListings(vertical?: Vertical | null): Promise<UListing[]> {
  let q = supabase.from("business_listings").select(COLS).order("name");
  if (vertical) q = q.eq("vertical", vertical);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as ListingRow[]).map(toListing);
}

export type Offer = { id: string; kind: "menu" | "product" | "service"; name: string; description: string | null; priceMinor: number | null; meta: string[]; unavailable: boolean };
export type Hours = { weekday: number; opens: string | null; closes: string | null; closed: boolean };
export type UBusiness = { biz: UListing; offers: Offer[]; hours: Hours[] };

export async function fetchUBusiness(slug: string): Promise<UBusiness | null> {
  const { data, error } = await supabase.from("business_listings").select(COLS).eq("slug", slug).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const biz = toListing(data as ListingRow);
  const [hours, offers] = await Promise.all([
    supabase.from("business_hours").select("weekday, opens, closes, is_closed").eq("business_id", biz.id).order("weekday"),
    fetchOffers(biz),
  ]);
  return { biz, offers, hours: (hours.data ?? []).map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes, closed: h.is_closed })) };
}

async function fetchOffers(b: UListing): Promise<Offer[]> {
  if (b.vertical === "food") {
    const { data } = await supabase.from("menu_items").select("id, name, description, price_minor, prep_minutes, is_available").eq("business_id", b.id).order("sort_order");
    return (data ?? []).map((m) => ({ id: m.id, kind: "menu" as const, name: m.name, description: m.description, priceMinor: m.price_minor, meta: m.prep_minutes ? [`${m.prep_minutes} min prep`] : [], unavailable: !m.is_available }));
  }
  if (b.vertical === "shopping") {
    const { data } = await supabase.from("products").select("id, name, description, price_minor, quantity, pickup_available").eq("business_id", b.id).eq("is_active", true).order("name");
    return (data ?? []).map((p) => ({ id: p.id, kind: "product" as const, name: p.name, description: p.description, priceMinor: p.price_minor, meta: [p.quantity > 0 ? `${p.quantity} in stock` : "Out of stock", p.pickup_available ? "Pickup" : ""].filter(Boolean), unavailable: p.quantity === 0 || !p.pickup_available }));
  }
  const { data } = await supabase.from("services").select("id, name, description, price_minor, duration_minutes, pricing_mode").eq("business_id", b.id).eq("is_active", true).order("name");
  return (data ?? []).map((s) => ({ id: s.id, kind: "service" as const, name: s.name, description: s.description, priceMinor: s.pricing_mode === "quote" ? null : s.price_minor, meta: [`${s.duration_minutes} min`], unavailable: false }));
}

export type CartLine = { kind: "menu" | "product"; id: string; qty: number };
/** Atomic server-side order: the database re-reads prices, checks stock and computes the total. Pay at pickup. */
export async function placeOrder(businessId: string, lines: CartLine[], pickupAt: Date | null, note: string): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase.rpc("place_order", { p_business: businessId, p_items: lines, p_pickup_at: pickupAt ? pickupAt.toISOString() : null, p_note: note.trim().slice(0, 500) || null });
  if (error) return { error: error.message };
  return { id: data as string };
}

export async function requestQuote(businessId: string, userId: string, serviceId: string | null, details: string): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase.from("quote_requests").insert({ business_id: businessId, customer_id: userId, service_id: serviceId, details: details.trim() }).select("id").single();
  return error || !data ? { error: "We couldn't send your request. Please try again." } : { id: data.id as string };
}

export type MyOrder = { id: string; status: string; totalMinor: number; pickupAt: string | null; createdAt: string; business: string; items: string };
export type MyQuote = { id: string; status: string; details: string; quotedMinor: number | null; preferredDate: string | null; createdAt: string; business: string };

export async function fetchMyOrders(userId: string): Promise<MyOrder[]> {
  const { data, error } = await supabase.from("orders").select("id, status, total_minor, pickup_at, created_at, business:businesses(name), items:order_items(name, quantity)").eq("customer_id", userId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as { id: string; status: string; total_minor: number; pickup_at: string | null; created_at: string; business: { name: string } | null; items: { name: string; quantity: number }[] }[])
    .map((o) => ({ id: o.id, status: o.status, totalMinor: o.total_minor, pickupAt: o.pickup_at, createdAt: o.created_at, business: o.business?.name ?? "Business", items: o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ") }));
}
export async function fetchMyQuotes(userId: string): Promise<MyQuote[]> {
  const { data, error } = await supabase.from("quote_requests").select("id, status, details, quoted_minor, preferred_date, created_at, business:businesses(name)").eq("customer_id", userId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as { id: string; status: string; details: string; quoted_minor: number | null; preferred_date: string | null; created_at: string; business: { name: string } | null }[])
    .map((q) => ({ id: q.id, status: q.status, details: q.details, quotedMinor: q.quoted_minor, preferredDate: q.preferred_date, createdAt: q.created_at, business: q.business?.name ?? "Business" }));
}

export type PlanItem = { key: string; kind: "booking" | "order" | "quote"; title: string; business: string; at: string; status: string; href: { pathname: string; params?: Record<string, string> } | null };
/** One chronological list of everything the customer has coming up: beauty bookings, order pickups and dated quote requests. Read-only v1 built from the real tables. */
export async function fetchMyPlan(userId: string): Promise<PlanItem[]> {
  const nowIso = new Date().toISOString(); const today = nowIso.slice(0, 10);
  const [appts, orders, quotes] = await Promise.all([
    supabase.from("appointments").select("id, starts_at, status, service:services(name), business:businesses(name)").eq("customer_user_id", userId).gte("starts_at", nowIso).in("status", ["confirmed", "pending_payment"]).order("starts_at").limit(50),
    supabase.from("orders").select("id, status, pickup_at, business:businesses(name), items:order_items(name, quantity)").eq("customer_id", userId).in("status", ["placed", "accepted", "preparing", "ready"]).order("created_at", { ascending: false }).limit(50),
    supabase.from("quote_requests").select("id, status, preferred_date, details, business:businesses(name)").eq("customer_id", userId).in("status", ["new", "quoted"]).gte("preferred_date", today).limit(50),
  ]);
  const items: PlanItem[] = [];
  for (const a of (appts.data ?? []) as unknown as { id: string; starts_at: string; status: string; service: { name: string } | null; business: { name: string } | null }[])
    items.push({ key: `b${a.id}`, kind: "booking", title: a.service?.name ?? "Appointment", business: a.business?.name ?? "", at: a.starts_at, status: a.status, href: { pathname: "/booking/[id]", params: { id: a.id } } });
  for (const o of (orders.data ?? []) as unknown as { id: string; status: string; pickup_at: string | null; business: { name: string } | null; items: { name: string; quantity: number }[] }[])
    if (o.pickup_at) items.push({ key: `o${o.id}`, kind: "order", title: `Pickup: ${o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}`, business: o.business?.name ?? "", at: o.pickup_at, status: o.status, href: { pathname: "/receipt/[kind]/[id]", params: { kind: "order", id: o.id } } });
  for (const q of (quotes.data ?? []) as unknown as { id: string; status: string; preferred_date: string | null; details: string; business: { name: string } | null }[])
    if (q.preferred_date) items.push({ key: `q${q.id}`, kind: "quote", title: `Quote: ${q.details.slice(0, 40)}`, business: q.business?.name ?? "", at: `${q.preferred_date}T09:00:00+08:00`, status: q.status, href: { pathname: "/receipt/[kind]/[id]", params: { kind: "quote", id: q.id } } });
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

/** Receipts: read-only views of the customer's own rows. The reference is derived from the id (same rule as the website). */
export const receiptRef = (kind: "order" | "quote", id: string) => `${kind === "order" ? "ORD" : "QTE"}-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
export type Receipt = { kind: "order" | "quote"; id: string; reference: string; status: string; business: string; city: string | null; createdAt: string; when: string | null; lines: { name: string; qty: number; unitMinor: number }[]; totalMinor: number | null; note: string | null; service: string | null };
export async function fetchReceipt(kind: "order" | "quote", id: string, userId: string): Promise<Receipt | null> {
  const biz = async (businessId: string) => { const { data } = await supabase.from("business_listings").select("name, city_municipality").eq("id", businessId).maybeSingle(); return { name: (data?.name as string | undefined) ?? "Business", city: (data?.city_municipality as string | null | undefined) ?? null }; };
  if (kind === "order") {
    const { data, error } = await supabase.from("orders").select("id, business_id, status, total_minor, pickup_at, note, created_at, items:order_items(name, quantity, unit_price_minor)").eq("id", id).eq("customer_id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const b = await biz(data.business_id as string);
    return { kind, id, reference: receiptRef(kind, id), status: data.status, business: b.name, city: b.city, createdAt: data.created_at, when: data.pickup_at, lines: ((data.items ?? []) as { name: string; quantity: number; unit_price_minor: number }[]).map((i) => ({ name: i.name, qty: i.quantity, unitMinor: i.unit_price_minor })), totalMinor: data.total_minor, note: data.note, service: null };
  }
  const { data, error } = await supabase.from("quote_requests").select("id, business_id, status, details, preferred_date, quoted_minor, created_at, service:services(name)").eq("id", id).eq("customer_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const b = await biz(data.business_id as string);
  return { kind, id, reference: receiptRef(kind, id), status: data.status, business: b.name, city: b.city, createdAt: data.created_at, when: data.preferred_date, lines: [], totalMinor: data.quoted_minor, note: data.details, service: (data.service as unknown as { name: string } | null)?.name ?? null };
}

export const statusLabel = (s: string) => s.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());
