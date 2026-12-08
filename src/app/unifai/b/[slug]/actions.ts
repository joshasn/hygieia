"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export type ActionState = { error?: string; success?: string; receiptHref?: string } | undefined;
type Line = { kind: "menu" | "product"; id: string; qty: number };

async function user(next: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user };
}

/** Places a pickup order through the `place_order` database function, which re-reads prices, checks stock and computes the total. */
export async function placeOrder(slug: string, businessId: string, lines: Line[], pickupLocal: string, note: string): Promise<ActionState> {
  const { supabase } = await user(`/unifai/b/${slug}`);
  const clean = lines.filter((l) => l.qty > 0 && (l.kind === "menu" || l.kind === "product")).map((l) => ({ kind: l.kind, id: l.id, qty: Math.min(50, Math.floor(l.qty)) }));
  if (clean.length === 0) return { error: "Add at least one item to your order." };
  let pickup: string | null = null;
  if (pickupLocal) { const d = new Date(`${pickupLocal}:00+08:00`); if (Number.isNaN(d.getTime())) return { error: "Choose a valid pickup time." }; pickup = d.toISOString(); }
  const { data: orderId, error } = await supabase.rpc("place_order", { p_business: businessId, p_items: clean, p_pickup_at: pickup, p_note: note.trim().slice(0, 500) || null });
  if (error) return { error: error.message.includes("place_order") ? "Ordering isn't available yet for this business." : error.message };
  return { success: "Order placed. The business will confirm it — you can follow its status under My orders.", receiptHref: `/unifai/receipt/order/${orderId}` };
}

/** Sends a quote / appointment request; RLS makes sure it belongs to the signed-in user and a published business. */
export async function requestQuote(slug: string, businessId: string, serviceId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, user: u } = await user(`/unifai/b/${slug}`);
  const details = String(fd.get("details") ?? "").trim(), date = String(fd.get("date") ?? "");
  if (details.length < 10) return { error: "Describe what you need in at least 10 characters." };
  if (details.length > 1500) return { error: "Please keep details under 1,500 characters." };
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a valid date." };
  const { data: q, error } = await supabase.from("quote_requests").insert({ business_id: businessId, customer_id: u.id, service_id: serviceId || null, details, preferred_date: date || null }).select("id").single();
  if (error) return { error: "We couldn't send your request. Please try again." };
  return { success: "Request sent. The business will reply with a quote — you can follow it under My orders.", receiptHref: `/unifai/receipt/quote/${q.id}` };
}
