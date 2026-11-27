# Instant booking

Customers book and are confirmed automatically. There is no approval queue.

## How it stays correct
- **All decisions are made in Postgres.** The app never decides that a slot is free or that a payment succeeded.
- `get_available_slots()` and `create_booking()` use the same function (`_slot_reason`), so what customers see is what the
  database accepts. It checks business hours, staff schedules, breaks, blocked dates/holidays, notice, max advance, slot grid,
  service duration + prep/cleanup buffers, existing bookings and live payment holds.
- **No double booking:** `create_booking()` takes a per-resource advisory lock and re-validates, and the table has a PostgreSQL
  *exclusion constraint* (`appointments_no_overlap`) over `(resource_key, time range incl. buffers)` for live bookings. Even a direct
  SQL insert cannot overlap. Resource = the staff member, or the business when it has no staff.
- **Idempotency:** `create_booking(..., idempotency_key)`; a retry returns the original booking. Webhooks are de-duplicated by
  provider event id in `payment_events`.
- Clients have **no write access** to appointments/payments. Everything goes through `create_booking`, `cancel_booking`,
  `reschedule_booking` (atomic: the old slot is kept unless the new one is secured), `set_booking_outcome`.

## Statuses
`pending_payment` (only while a deposit is genuinely awaited) · `confirmed` · `completed` · `cancelled_by_customer` ·
`cancelled_by_business` · `no_show` · `refunded` · `expired` (a payment hold that lapsed/was abandoned — added so the slot is released).

## Payments
- Business setting: none / fixed / percentage / full. Deposit bookings are held (default 15 min) as `pending_payment`.
- Confirmation happens **only** in `apply_payment_event()` (service-role only), called by the signature-verified webhook
  `/api/payments/webhook/paymongo`. It checks the amount, ignores replays, handles failed/cancelled/expired, and refunds
  (flags `refund_pending`) when a payment arrives after the slot was lost.
- Hosted checkout (GCash, Maya, card) is created by `/api/payments/checkout`.
- **Not live yet:** needs a PayMongo account, `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` on a
  publicly reachable deployment, and the event shapes verified in PayMongo's sandbox. Until then deposit bookings are refused
  gracefully (the hold is released) and no-deposit bookings work normally. Refunds are *flagged* in the database; issuing the
  refund through the provider is not automated yet.

## Tests
`supabase/tests/instant_booking.sql` — rolled-back transaction covering the ten required scenarios plus constraints and RLS.
A single transaction cannot run two truly simultaneous sessions; the race guarantee rests on the lock + exclusion constraint,
which the tests hit directly. A real two-client load test has not been run.
