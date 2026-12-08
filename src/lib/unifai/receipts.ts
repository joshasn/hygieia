import { createClient } from "@/utils/supabase/server";

/** Receipts are read-only views of rows the signed-in customer already owns (RLS). The reference is derived from the id, so no extra column is needed. */
export const receiptRef = (kind: "order" | "quote", id: string) => `${kind === "order" ? "ORD" : "QTE"}-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export type Receipt = {
  kind: "order" | "quote"; id: string; reference: string; status: string; business: string; city: string | null; createdAt: string;
  when: string | null;                     // pickup time (order) or preferred date (quote)
  lines: { name: string; qty: number; unitMinor: number }[];
  totalMinor: number | null;               // order total, or the quoted amount
  note: string | null; service: string | null;
};

export async function getReceipt(kind: "order" | "quote", id: string): Promise<Receipt | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const biz = async (businessId: string) => {
    const { data } = await sb.from("business_listings").select("name, city_municipality").eq("id", businessId).maybeSingle();
    return { name: (data?.name as string | undefined) ?? "Business", city: (data?.city_municipality as string | null | undefined) ?? null };
  };
  if (kind === "order") {
    const { data } = await sb.from("orders").select("id, business_id, status, total_minor, pickup_at, note, created_at, items:order_items(name, quantity, unit_price_minor)").eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (!data) return null;
    const b = await biz(data.business_id);
    const items = (data.items ?? []) as { name: string; quantity: number; unit_price_minor: number }[];
    return { kind, id, reference: receiptRef(kind, id), status: data.status, business: b.name, city: b.city, createdAt: data.created_at, when: data.pickup_at, lines: items.map((i) => ({ name: i.name, qty: i.quantity, unitMinor: i.unit_price_minor })), totalMinor: data.total_minor, note: data.note, service: null };
  }
  const { data } = await sb.from("quote_requests").select("id, business_id, status, details, preferred_date, quoted_minor, created_at, service:services(name)").eq("id", id).eq("customer_id", user.id).maybeSingle();
  if (!data) return null;
  const b = await biz(data.business_id);
  return { kind, id, reference: receiptRef(kind, id), status: data.status, business: b.name, city: b.city, createdAt: data.created_at, when: data.preferred_date, lines: [], totalMinor: data.quoted_minor, note: data.details, service: (data.service as unknown as { name: string } | null)?.name ?? null };
}
