# HYGIEIA — Phase 1 architecture notes

## Starting point
Greenfield: the Hygieia folder was empty and no Supabase schema existed, so nothing was reused or overwritten.

## Stack
Next.js 16 (App Router, `src/`), React 19, Tailwind v4, Supabase (`@supabase/ssr`). Next 16 uses `src/proxy.ts` in place of `middleware.ts`.

## Localisation — `src/config/locale.ts`
Single source for PHP currency (amounts stored as integer centavos), `Asia/Manila`, PH mobile normalisation (E.164), address shape. `supportedLanguages` is `["en"]`; add `fil` message files later.

## One account, two experiences
- `profiles` is 1:1 with `auth.users` (trigger-created).
- Business access = rows in `business_members` (`owner | manager | staff`).
- The header `WorkspaceSwitcher` navigates between `/account` and `/business/[slug]` without sign-out.
- **Enforcement is server-side**: `src/proxy.ts` requires a session; `business/[slug]/layout.tsx` verifies membership (404 otherwise); RLS in the database is the final gate.
- Workspace creation goes through the `create_business_workspace()` RPC (business + owner + free subscription in one transaction). There is intentionally no INSERT policy on `businesses`.

## Plans & entitlements
`plans` + `plan_features` (feature_key, enabled, limit_value). `src/lib/entitlements.ts` reads them; the UI asks `has('ai_receptionist')` / `limit('max_staff')`. Repricing or changing limits is a data change. Prices are proposed test values (₱0 / 499 / 999 / 1,799).

## Payments (architecture only)
No provider is wired and no credentials exist. `subscriptions` has provider-agnostic columns (`provider`, `provider_*_id`, period dates). Phase 2: a server-only `PaymentProvider` interface (e.g. PayMongo/Xendit for GCash, Maya, cards), webhook route using the service role to write `subscriptions`. Subscription writes have no client RLS policy by design.

## Sample data
`src/lib/sample-data.ts` is fictional UI-preview content, labelled "Sample" everywhere, with booking disabled. Listings are never ranked by price tier.

## Migrations (`supabase/migrations`)
1. `…000001_core_schema.sql` — tables, enums, triggers, helper functions, workspace RPC
2. `…000002_rls_policies.sql` — RLS on every table
3. `…000003_seed_reference_data.sql` — categories, plans, features (no fake businesses)
