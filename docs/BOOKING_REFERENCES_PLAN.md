# Phase 8: Book this look (booking references)

Goal: a customer who likes a portfolio post, or has their own reference photo, can attach it to a booking so the business and the assigned
professional see exactly which look was requested. **No new booking engine**: the existing `create_booking` flow (availability, advisory
lock, exclusion constraint, deposit holds, webhook confirmation) is unchanged. References are written *after* it succeeds.

## Rules
| Topic | Decision |
|---|---|
| Writes | Only through `attach_booking_references` / `detach_booking_reference` (security definer). The table has no client write access. |
| Who can attach | The booking's customer, only while the booking is `pending_payment` or `confirmed`. Posts must be published (unpublished or foreign ids are skipped). A customer can only attach their own private references (others' ids are skipped, nothing leaks). Max 5 per booking. |
| Who can read | The customer, owners/managers (`view_all_appointments`) and the assigned professional: exactly the people who can already read that appointment (same rule as `appointments_team_read`). Nobody else. |
| Private photos | A customer's private reference photo is visible to the business **only** through a booking reference, and only to those people. The storage policy and the `customer_references` read policy follow `booking_references`, so removing the reference (or cancelling) removes access again. |
| No orphans | When a booking becomes `cancelled_*`, `expired` (failed or lapsed payment) or `refunded`, its references are deleted by a trigger. A rejected or double-booked attempt never creates an appointment, so the app never attaches anything. |
| Unpublished posts | If the business later archives a post, the business still sees it on the booking; anyone else sees it as no longer available. |
| UI | "Book this look" on a post opens the existing booking screen with the post attached and its service pre-selected; the customer can remove it, or add up to 5 of their own reference photos with a clear sharing notice. The business sees the references on the booking. |

## Out of scope (Phase 9)
Conversion analytics (`inspiration_events`, "booking_started/confirmed"), moderation and reporting.

## Verification
`supabase/tests/booking_references.sql` runs the real `create_booking` and payment-event functions: double-booking attempts leave no references, failed or lapsed payments
remove them, cancellation removes them, permissions per role, private photo access, limits. Mobile typecheck.
