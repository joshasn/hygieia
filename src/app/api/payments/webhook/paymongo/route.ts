import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import { normalizeEvent, verifyWebhook } from "@/lib/payments/paymongo";

export const dynamic = "force-dynamic";

/**
 * PayMongo webhook. The ONLY place a payment can confirm a booking.
 *  1. verify the signature over the RAW body (rejects forgeries and replays older than 5 min)
 *  2. hand a normalised event to apply_payment_event(), which is idempotent per event id and checks the amount
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  const check = verifyWebhook(raw, req.headers.get("paymongo-signature"));
  if (!check.ok) return NextResponse.json({ error: "invalid_signature" }, { status: 400 });

  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad_json" }, { status: 400 }); }
  const ev = normalizeEvent(body);
  if (!ev) return NextResponse.json({ ok: true, ignored: true });

  const admin = adminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const { data, error } = await admin.rpc("apply_payment_event", {
    p_provider: "paymongo", p_event_id: ev.eventId, p_type: ev.type,
    p_payment_id: ev.paymentId ?? null, p_provider_ref: ev.sessionId ?? null,
    p_amount_minor: ev.amountMinor ?? null, p_method: ev.method ?? null, p_payload: body as object,
  });
  // 5xx makes the provider retry; duplicates are safe because processing is idempotent.
  if (error) return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  return NextResponse.json({ ok: true, result: data });
}
