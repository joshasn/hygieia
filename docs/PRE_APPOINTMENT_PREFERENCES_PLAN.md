# Pre-Appointment Preferences: Implementation Plan

## What already exists (reused, not rebuilt)
| Need | Existing piece | Decision |
|---|---|---|
| Reference images (upload / Inspiration / AI Studio) | `booking_references` + `attach_booking_references`, `attach_booking_design`, `detach_booking_reference`, `get_booking_references`; private `customer-references` bucket, business read policy only while a booking reference points at the file; max 5 per booking trigger; purge on cancel/expire/refund | **Reuse as the image store.** No `appointment_preference_images` table (it would duplicate access rules and risk leaking). Images stay private by default. |
| Internal notes customers cannot see | `appointment_internal_notes` + `internal_notes_read` policy + add-note RPC | **Reuse.** |
| Team access rule | `appointments_team_read`: `view_all_appointments` OR assigned staff (`_my_staff_id`) | **Mirror exactly** (owner/manager yes, assigned staff yes, other staff no). |
| Notifications | `notifications` table, `_notify_team(business, staff, type, title, body, appt, exclude)` | **Reuse.** |
| Booking creation | `create_booking` (idempotent, no change) | **Untouched.** Preferences are saved after the booking exists, like references. Instant booking is not affected. |

## New database (one additive migration, `20261128000012_appointment_preferences.sql`)
- `appointment_preferences`: `appointment_id` PK, `business_id`, `customer_user_id`, `service_id`, `category` (slug), `styles text[]` (max 6), `options jsonb` (object of field_key to string or string[]), `expectation` (`close_to_reference` / `open_to_recommendations` / `decide_on_arrival`), `notes` (max 1000 chars), `reviewed_at`, `reviewed_by`, `created_at`, `updated_at`. Select-only RLS (customer, or team by the rule above). **All writes go through RPCs.**
- `business_preference_options`: `business_id`, `category`, `field_key`, `enabled`, `choices text[]`. Businesses decide which fields and choices customers see. If a business defines nothing, customers see the generic category defaults, and the UI says nothing about inventory, prices or capability.
- Add missing categories (`tattoos`, `massage`, `pet-grooming`, `auto-detailing`) to `business_categories` with `on conflict do nothing`. Existing rows untouched.
- RPCs (SECURITY DEFINER, `authenticated` only, public/anon revoked):
  - `save_appointment_preferences(appt, styles, options, expectation, notes)`: customer owns the booking and it is `pending_payment`/`confirmed` and not started; validates lengths/enums; upserts; **never changes service, price, duration or time**; notification to team is throttled (new: immediate; edit: at most one per 30 min per appointment).
  - `get_appointment_preferences(appt)`: customer or team.
  - `mark_preferences_reviewed(appt, reviewed)`: team with `mark_appointments`/`manage_appointments` or assigned staff.
  - `get_preference_options(business, category)` / `set_preference_options(...)`: read for any signed-in user, write for `manage_services`-style permission (owner/manager).
- Purge preferences with the existing cancel/expire/refund purge path; completed bookings keep history.
- SQL tests `supabase/tests/appointment_preferences.sql` covering the 11 requested scenarios.

## Mobile
- `src/lib/preferences.ts`: category catalog (Nails, Hair, Lashes, Tattoos, Barbers, Esthetics, Massage, Pet Grooming, Auto Detailing: style cards and field definitions), RPC wrappers, validation.
- `src/components/preferences/`: `PreferencesForm` (title "Your Appointment Preferences", subtitle, style cards, dynamic fields, image tray, expectation, notes "Anything else your professional should know?", sharing notice), `PreferenceSummary` (read-only), `ImageTray` (upload, saved Inspiration, AI Studio designs).
- Booking flow (`app/book/[slug].tsx`): one optional, collapsed "Add preferences (optional)" step between time selection and review. Skip is the default. Draft is kept in memory and persisted in AsyncStorage keyed by business and service, so leaving to AI Studio and back loses nothing. Saved after the booking is created. Failure to save preferences never fails the booking; the customer is told and can add them from the booking page.
- Booking detail (`app/booking/[id].tsx`): "Your preferences" summary plus Edit while the appointment is upcoming. If the customer wants a different service, they are directed to reschedule/rebook, never silently switched.
- Business `AppointmentSheet`: "Appointment Preferences" section (style, customization, images with full-screen preview via the existing reference list, notes, expectation, appointment time, "Mark as reviewed"), internal notes stay below, hidden from customers.
- Business option settings: a small "Appointment preferences" section in business settings to enable/disable fields and edit choices.

## Privacy and security
- Images never leave the private buckets; business access is only via the existing policy while attached. Nothing is sent to an AI provider by this feature.
- Clear notice at the image tray: shared only with this business for this appointment.
- File type/size validation reuses `uploadReferenceWithId`.

## Order of work
1. Migration and SQL tests, 2. data layer and catalog, 3. customer form and booking flow, 4. booking detail summary/edit, 5. business view and option settings, 6. tsc, lint, tests, final report.

## Known gaps to report at the end
Expo Web is not set up for the mobile app, so web verification is limited to type-checking; Android is untested.
