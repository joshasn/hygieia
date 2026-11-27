import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { createCheckoutSession, paymongoConfigured } from "@/lib/payments/paymongo";
import { SITE } from "@/config/site";

export const dynamic = "force-dynamic";

/**
 * POST { appointment_id }  with  Authorization: Bearer <user access token>
 * Creates (or returns the existing) hosted checkout for a pending-payment booking. The booking is NOT confirmed here —
 * only the verified webhook confirms it.
 */
export async function POST(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const { appointment_id: appointmentId } = (await req.json().catch(() => ({}))) as { appointment_id?: string };
  if (!token || !appointmentId) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const admin = adminClient();
  if (!admin || !paymongoConfigured()) return NextResponse.json({ error: "payments_not_configured" }, { status: 503 });

  // Who is calling? Validate the user's token with Supabase Auth (never trust a client-supplied user id).
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data: u } = await anon.auth.getUser(token);
  if (!u.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { data: appt } = await admin.from("appointments").select("id, reference, status, customer_user_id, hold_expires_at, deposit_minor, service:services(name)").eq("id", appointmentId).maybeSingle();
  if (!appt || appt.customer_user_id !== u.user.id) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (appt.status !== "pending_payment" || !appt.hold_expires_at || new Date(appt.hold_expires_at) <= new Date()) return NextResponse.json({ error: "hold_expired" }, { status: 409 });

  const { data: payment } = await admin.from("payments").select("id, amount_minor, status, checkout_url").eq("appointment_id", appt.id).eq("status", "pending").maybeSingle();
  if (!payment) return NextResponse.json({ error: "no_pending_payment" }, { status: 409 });
  if (payment.checkout_url) return NextResponse.json({ checkout_url: payment.checkout_url });       // idempotent: never create two checkouts

  try {
    const service = (appt.service as unknown as { name: string } | null)?.name ?? "Appointment";
    const session = await createCheckoutSession({
      amountMinor: payment.amount_minor, description: `Deposit — ${service}`, reference: appt.reference, paymentId: payment.id,
      successUrl: `${SITE.url}/payment/return?ref=${appt.reference}`, cancelUrl: `${SITE.url}/payment/return?ref=${appt.reference}&cancelled=1`,
    });
    await admin.rpc("attach_payment_checkout", { p_payment_id: payment.id, p_provider_ref: session.id, p_checkout_url: session.checkoutUrl });
    return NextResponse.json({ checkout_url: session.checkoutUrl });
  } catch {
    return NextResponse.json({ error: "provider_error" }, { status: 502 });
  }
}
