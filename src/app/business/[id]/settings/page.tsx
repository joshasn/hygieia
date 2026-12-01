import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { Announce, BlockedDates, RulesForm, type Rules } from "./Client";

export default async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("manage_business_settings")) redirect(`/business/${id}`);
  const [bs, bl, st] = await Promise.all([
    supabase.from("booking_settings").select("*").eq("business_id", id).maybeSingle(),
    supabase.from("blocked_dates").select("id, starts_at, ends_at, reason, staff_id").eq("business_id", id).gte("ends_at", new Date().toISOString()).order("starts_at"),
    supabase.from("staff_members").select("id, display_name").eq("business_id", id).eq("is_active", true).is("removed_at", null).order("sort_order"),
  ]);
  const s = bs.data as (Rules & Record<string, unknown>) | null;
  if (!s) return <p className="text-stone">Booking settings were not found for this business.</p>;
  const initial: Rules = { instant_booking_enabled: s.instant_booking_enabled, bookings_paused: s.bookings_paused, slot_interval_minutes: s.slot_interval_minutes, min_notice_minutes: s.min_notice_minutes, max_advance_days: s.max_advance_days,
    default_buffer_before_minutes: s.default_buffer_before_minutes, default_buffer_after_minutes: s.default_buffer_after_minutes, deposit_type: s.deposit_type, deposit_value: s.deposit_value, hold_minutes: s.hold_minutes,
    allow_customer_cancellation: s.allow_customer_cancellation, cancellation_window_hours: s.cancellation_window_hours, early_cancel_refund: s.early_cancel_refund, late_cancel_refund: s.late_cancel_refund,
    allow_customer_reschedule: s.allow_customer_reschedule, reschedule_window_hours: s.reschedule_window_hours };
  return (
    <div>
      <p className="eyebrow">Settings</p>
      <h1 className="display text-3xl mt-2">Booking rules & availability</h1>
      <p className="mt-1 text-sm text-stone">These rules are used by the booking engine for every customer booking, on the web and in the app.</p>
      <h2 className="mt-8 font-medium">Booking rules</h2><div className="mt-3"><RulesForm businessId={id} initial={initial} /></div>
      <h2 className="mt-10 font-medium">Blocked dates & holidays</h2><div className="mt-3"><BlockedDates businessId={id} blocks={(bl.data ?? []) as never} staff={(st.data ?? []) as never} /></div>
      <h2 className="mt-10 font-medium">Announce to the team</h2><div className="mt-3"><Announce businessId={id} /></div>
    </div>
  );
}
