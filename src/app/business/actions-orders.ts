"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";

export type Result = { error?: string } | undefined;

/** Moves an order along its lifecycle through `set_order_status` (members only; the database validates the transition and restores stock on cancel). */
export async function setOrderStatus(businessId: string, orderId: string, status: string): Promise<Result> {
  const sb = await createClient();
  const { error } = await sb.rpc("set_order_status", { p_order: orderId, p_status: status });
  if (error) return { error: error.message };
  revalidatePath(`/business/${businessId}/orders`);
}

/** Replies to a quote request. RLS only lets members of the business update its requests. */
export async function answerQuote(businessId: string, quoteId: string, status: "quoted" | "declined" | "closed", quotedPesos?: number): Promise<Result> {
  if (status === "quoted" && !(typeof quotedPesos === "number" && quotedPesos >= 0 && quotedPesos < 10_000_000)) return { error: "Enter a valid quote amount." };
  const sb = await createClient();
  const { error } = await sb.from("quote_requests").update({ status, quoted_minor: status === "quoted" ? Math.round((quotedPesos ?? 0) * 100) : null }).eq("id", quoteId).eq("business_id", businessId);
  if (error) return { error: "We couldn't save that. Please try again." };
  revalidatePath(`/business/${businessId}/quotes`);
}
