# UNIFAI universal business onboarding

Route: `/business/onboarding` (4 steps → preview → submit for approval → confirmation). One flow for every industry.

## Architecture
- `src/lib/onboarding/registry.ts` — **config-driven category registry** (Beauty, Food & Drink, Shopping, Services). Each entry declares business types,
  which item fields step 3 shows, labels, which modes (appointments / orders / pickup) step 4 offers, and the industry tools enabled for the account.
  Adding an industry = adding an entry; no new routes or forks.
- `types.ts` (one shared schema), `validation.ts` (per-step rules, driven by the registry), `repository.ts` (data-access seam), `useDraft.ts` (draft store).
- `src/components/onboarding/` — `Flow` (navigation/state), `Steps`, `Preview`, `Stepper`, `ImageUpload`, `ui` (inputs, toggle, buttons, alerts).
- Tokens (`cream`, `card`, `charcoal`, `olive`, `edge`…) are appended to `globals.css` `@theme`; they don't change existing HYGIEIA tokens. `lucide-react` was added.

## Prototype (works today, browser only)
- Draft autosaves to `localStorage` (`unifai.onboarding.draft.v1`) and survives reloads; "Save & continue later" confirms and exits.
- Images are downscaled in the browser and stored as data URLs inside the draft (quota errors are surfaced).
- "Submit for approval" writes a local receipt only. The confirmation screen states the listing is **not live** and, in prototype mode, that nothing was sent to the review team.

## Production wiring still to do
1. Implement `supabaseRepository` (same `OnboardingRepository` interface) and swap `repository` in `repository.ts`.
2. Save draft → the applicant's draft row via `start_application()` / `business_applications` (the existing workflow in `BUSINESS_APPROVAL.md`). That table has no
   columns for items/menus/availability by category, so add a migration (e.g. `business_listing_drafts` jsonb or normalized item tables) and extend
   `submit_application` / `admin_approve_application` to create the business, offerings and hours from it. Approval logic stays in those SQL functions — don't duplicate it in the UI.
3. The existing `business_type` enum (solo_professional, salon…) is Beauty-specific; map or generalise it, and note verification requirements (`business_verification_requirements`) and
   consent/terms are not collected by this flow yet.
4. Upload images to Storage instead of data URLs; require auth at submit.
5. **Remove the demo auth exemption.** `/business/*` is protected by `src/utils/supabase/proxy.ts`, but `/business/onboarding` is deliberately exempted
   (marked `DEMO EXEMPTION`) so the prototype can be demoed signed-out; it is public while nothing leaves the browser. Delete `pathname !== "/business/onboarding" &&`
   from that file before wiring the real Supabase submit, and require auth at submit.
