import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * PayMongo adapter (GCash, Maya, cards). Nothing here fakes a result: with no keys configured every call reports
 * "not configured". VERIFY the request/event shapes against PayMongo's docs and sandbox before launch.
 */
export const paymongoConfigured = () => Boolean(process.env.PAYMONGO_SECRET_KEY);

export async function createCheckoutSession(args: { amountMinor: number; description: string; reference: string; paymentId: string; successUrl: string; cancelUrl: string }) {
  const key = process.env.PAYMONGO_SECRET_KEY;
  if (!key) throw new Error("PAYMONGO_SECRET_KEY is not set");
  const res = await fetch("https://api.paymongo.com/v1/checkout_sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
    body: JSON.stringify({
      data: { attributes: {
        send_email_receipt: false, show_description: true, show_line_items: true,
        description: args.description, reference_number: args.reference,
        line_items: [{ currency: "PHP", amount: args.amountMinor, name: args.description, quantity: 1 }],
        payment_method_types: ["gcash", "paymaya", "card"],
        success_url: args.successUrl, cancel_url: args.cancelUrl,
        metadata: { payment_id: args.paymentId },
      } },
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.data?.id || !json?.data?.attributes?.checkout_url) throw new Error(`PayMongo error ${res.status}`);
  return { id: json.data.id as string, checkoutUrl: json.data.attributes.checkout_url as string };
}

/** Verifies the `Paymongo-Signature` header: HMAC-SHA256 of `${t}.${rawBody}` with the webhook secret. */
export function verifyWebhook(rawBody: string, header: string | null): { ok: boolean; live: boolean } {
  const secret = process.env.PAYMONGO_WEBHOOK_SECRET;
  if (!secret || !header) return { ok: false, live: false };
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = parts.t;
  if (!t) return { ok: false, live: false };
  // Reject stale timestamps (replay protection): 5 minutes.
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return { ok: false, live: false };
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const safeEq = (a?: string) => {
    if (!a) return false;
    const x = Buffer.from(a), y = Buffer.from(expected);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  if (safeEq(parts.li)) return { ok: true, live: true };
  if (safeEq(parts.te)) return { ok: true, live: false };
  return { ok: false, live: false };
}

export type NormalizedEvent = { eventId: string; type: "paid" | "failed" | "cancelled" | "expired" | "refunded" | "ignored"; sessionId?: string; paymentId?: string; amountMinor?: number; method?: string };

/** Maps a PayMongo event payload to the small vocabulary our database understands. Unknown events are 'ignored'. */
export function normalizeEvent(body: any): NormalizedEvent | null {
  const eventId = body?.data?.id as string | undefined;
  const kind = body?.data?.attributes?.type as string | undefined;
  const inner = body?.data?.attributes?.data;
  if (!eventId || !kind) return null;
  const attrs = inner?.attributes ?? {};
  const pay = Array.isArray(attrs.payments) ? attrs.payments[0] : undefined;
  const base = { eventId, sessionId: inner?.type === "checkout_session" ? (inner?.id as string) : undefined, paymentId: (attrs.metadata?.payment_id as string | undefined) };
  switch (kind) {
    case "checkout_session.payment.paid":
      return { ...base, type: "paid", amountMinor: pay?.attributes?.amount ?? attrs.line_items?.[0]?.amount, method: pay?.attributes?.source?.type };
    case "payment.failed":
      return { ...base, type: "failed", paymentId: base.paymentId ?? attrs.metadata?.payment_id };
    case "payment.refunded":
      return { ...base, type: "refunded", amountMinor: attrs.amount, paymentId: base.paymentId };
    default:
      return { ...base, type: "ignored" };
  }
}
