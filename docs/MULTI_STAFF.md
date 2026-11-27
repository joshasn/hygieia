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
