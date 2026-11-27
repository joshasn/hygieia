# Multi-staff workspaces

One app, one account system. What a person sees depends on their **role in the active workspace** (`my_workspaces()`):
Customer → Home / Discover / Account · Owner & Manager → Overview / Calendar / Bookings / Customers / More · Staff → My Dashboard / My Schedule / My Appointments / My Profile.

## Model
- `business_members` — a PERSON at a business: `role` (owner | manager | staff) + extra `permissions[]`. One row per business, so one
  account can work at several businesses, be a customer, and own another business.
- `staff_members` — a PROFESSIONAL (bookable calendar), linked to the person by `user_id`. Never deleted: removal deactivates it
  (`is_active=false, removed_at`) and deletes only the membership, so appointment history is preserved.
- `business_invitations` — invite by email (name, phone, role, permissions, services). Accepting requires being signed in with the
  invited email. No shared logins.

## Permissions (enforced by `has_perm()` in RLS and functions)
Owner: everything, incl. billing & ownership (never grantable). Manager defaults: view/manage all bookings, cancel bookings,
manage staff schedules, approve time off, customer contact, operational analytics. Staff defaults: update their own appointments.
Grantable extras: manage_staff, manage_services, manage_portfolio, manage_business_settings, view_financials, cancel_bookings, …
Nobody can grant a permission they don't hold; nobody changes their own access; managers can't manage managers; staff have no direct write
access to memberships. Billing (`subscriptions`) and payments are readable only by the owner / `view_financials`.

## Scheduling & assignment
Working hours, breaks, days off and approved time off all feed the same availability engine used for booking.
Approved time off writes a `blocked_dates` row, so slots disappear immediately. "Any available professional" picks only staff who
are eligible for the service (`service_staff`; with `booking_settings.require_service_assignment` a service must be explicitly
assigned), working, and free. Reassignment (`reassign_appointment`, used on removal) re-validates the new professional under lock.

## Mapping to the requested table names
staff_profiles ✓ · staff_invitations = `business_invitations` · staff_permissions = `business_members.permissions` ·
staff_services = `service_staff` · staff_schedules ✓ · staff_breaks ✓ · staff_time_off_requests ✓ ·
staff_notifications = `notifications` (user- and business-scoped) · appointment_staff_assignments = `appointments.staff_id` +
`appointment_events` history.

## Not done / needs a decision
- Invitation **emails are not sent** (no mail provider yet): existing accounts get an in-app notification; others must register with
  that email and open Account → Invitations (the app also handles `hygieia://invite/<id>`).
- Appointment reminders: `send_appointment_reminders()` exists but needs a scheduler (pg_cron / Supabase cron) and push delivery.
- Profile photo upload, staff "availability preferences" (beyond time-off requests) and per-service availability toggles are not built.
- Run order: migrations 0008 then 0009, then `supabase/tests/instant_booking.sql` and `supabase/tests/multi_staff.sql`.

## Staff removal workflow (migration 0011)
Staff Management → select a person → **Remove staff member…** opens a guided flow:
1. **Review** (`staff_removal_preview`): services, upcoming count, next appointment, pending time-off / change requests / invitation, and for every
   appointment the colleagues who can actually take it (qualified, working, free, buffers respected, no overlap).
2. **Decide**: A Reassign (individually, bulk-selected, or "auto-reassign all possible") · B Cancel (selected or all; explicit confirmation;
   paid deposits refunded in full, customers notified) · C Keep for now (owner only: access ends and the person stops being bookable, remaining
   appointments stay visible to managers and are flagged "Needs attention" on the Overview until resolved).
3. **Confirm** → `remove_staff_member()` runs ONE transaction: applies every decision, revokes this business's membership, deactivates the
   professional (never deletes), closes pending time-off/change requests, withdraws the invitation, notifies customers/staff/admins and writes
   `staff_removal_audit` (who, when, reason, per-appointment outcome incl. who received it and refund owed). If any single appointment can't be
   moved (e.g. the replacement just got booked) the WHOLE removal aborts with a list of what failed — nothing is half-applied.
- Appointments in progress are never reassigned/cancelled by the workflow; completed history is never touched.
- Their other businesses and their customer account are unaffected. Staff cannot remove themselves; they can "Ask the owner to remove me".
- Later cleanup: `resolve_staff_appointments()` (same plan format) and `staff_with_orphaned_appointments()`; the removal completes by itself
  once nothing is left.
- Email/SMS/push for these notifications are not wired yet (in-app only).
