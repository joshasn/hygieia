# Business application & approval

**Rule:** anyone can join as a customer; only approved applicants can operate a business. Enforced by RLS and
`SECURITY DEFINER` workflow functions in Postgres, never by hiding UI.

## Flow
`draft → submitted → under_review → (info_required ↔ submitted) → approved | rejected`; an approved business can be `suspended` and reinstated.
- Applicants: `start_application()`, edit while `draft`/`info_required`, `submit_application()` (validates fields, hours, consent and the
  documents required for their business type). One open application per person.
- Admins: `admin_start_review`, `admin_request_info`, `admin_reject_application`, `admin_approve_application`
  (creates the business, owner membership, free subscription, categories and opening hours), `admin_suspend_business`,
  `admin_reinstate_business`, `admin_transfer_ownership`, `admin_purge_abandoned_drafts`. Admins cannot review their own application.
- Documents: private bucket `application-documents` (PDF/JPG/PNG/WEBP/HEIC, 10 MB). Admins view them through 5-minute signed URLs.
- Verification policy is data: `business_verification_requirements` (per business type). The seeded policy is a **proposal** — have the
  business/legal team confirm what Philippine requirements apply, then change rows.

## Create the first administrator (database owner only)
Sign up in the app (or Supabase Auth) with the admin's email, then run in the SQL editor:
```sql
insert into public.admin_users (user_id, role)
select id, 'admin' from auth.users where email = 'ADMIN_EMAIL_HERE';
```
`role = 'admin'` can also suspend/reinstate and transfer ownership; `'reviewer'` can review applications only.
Admin console: `/admin` on the website (not linked publicly, `noindex`). Enable MFA for admin accounts in Supabase Auth.

## Tests
`supabase/tests/application_workflow.sql` simulates customers and an admin through RLS (74 checks) and always rolls back.

## Known follow-ups
- Push notifications: `push_tokens` table exists; Expo push delivery isn't wired yet (in-app notifications work).
- Abandoned drafts: schedule `admin_purge_abandoned_drafts(30)` (or use the admin tool) and delete the returned storage paths.
- Storage policies and the mobile upload flow have not been exercised end-to-end with real accounts.
