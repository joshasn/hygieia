# UNIFAI — architecture proposal (for approval)

Status: **proposal only. No implementation of the roadmap starts until this is approved.**
Everything marked *exists* was found by reading the repo and the live Supabase schema; nothing here overwrites it.

---

## 1. What the repository is today

| Area | What exists |
|---|---|
| Web (`src/`) | Next.js 16 (App Router, Turbopack), React 19, Tailwind v4, Supabase SSR. Public site, business workspace (`/business/[id]/*`), admin console (`/admin`), UNIFAI onboarding (`/business/onboarding`) and UNIFAI discovery/ordering pages (`/`, `/unifai/*`). |
| Mobile (`mobile/`) | Expo 58 / React Native 0.88 / expo-router. Tabs: Home, Discover, Explore (inspiration), Bookings, Studio (AI), Account. Plus booking, reschedule, workspace (business), staff admin, apply/application screens. **HYGIEIA-branded.** |
| Backend | Supabase Postgres, 31 migrations, RLS on every table, `SECURITY DEFINER` workflow functions. No Edge Functions yet. |
| AI | `ai-service/` (Python/FastAPI; AI Studio + embeddings). |
| Payments | PayMongo for appointment deposits (`payments` is appointment-only), webhook ledger exists. |
| Admin | `/admin`: application review, content reports. Roles `admin` / `reviewer` in `admin_users`. |

**Existing tables (grouped):** identity `profiles`, `customers`; tenancy `businesses`, `business_members`, `business_invitations`, `business_categories(+links)`, `business_hours`, `plans`, `plan_features`, `subscriptions`; beauty `services`, `staff_*`, `appointments*`, `portfolios`, `booking_settings`, `blocked_dates`, inspiration/AI tables, `reviews`, `favorites`; approval `business_applications(+documents, reviews)`, `business_verification_requirements`, `admin_users`, `admin_audit_log`; messaging `notifications`, `push_tokens`; **added this session** `businesses.vertical`, `menu_items`, `products`, `product_collections`, `orders`, `order_items`, `quote_requests`, `services.pricing_mode`, RPCs `place_order`, `set_order_status`, `business_customer_contacts` (the last migration, `…000003_ordering.sql`, is written but **not yet applied** to the live project).

**Work already done toward UNIFAI (this branch family):** category registry + 4-step universal onboarding UI (local prototype), `vertical` on businesses, discovery pages per vertical, pickup ordering and quote requests (web), orders/quotes pages in the business workspace, UNIFAI at `/` with HYGIEIA at `/hygieia`.

**Gaps against the spec (honest list):** no restaurant reservations, no planner, no arrival-aware ordering controls, no refunds, no per-country config, no feature flags, no category management UI, orders have no payments, onboarding is not wired to Supabase, mobile app is beauty-only and HYGIEIA-branded, auth/account/workspace screens still say HYGIEIA.

---

## 2. Proposed architecture

**Principle: evolve, don't rebuild.** One Supabase project, one `auth.users` account per person, one `businesses` row per business. `businesses.vertical` + a module registry decide which tools exist. Beauty keeps its tables untouched; new verticals add tables *beside* them, joined by shared customer / business / payment infrastructure.

```
                 ┌────────────────────── Supabase ──────────────────────┐
 Customer app ──▶│ Auth · Postgres (RLS) · Storage · Edge Functions     │◀── Admin dashboard
 (Expo, mobile)  │  one schema, many verticals                          │    (Next.js /admin)
 Web storefront ─▶│  place_order / book / reserve RPCs (atomic, definer) │
 (Next.js, public)│  webhooks (payments)  ·  scheduled jobs (reminders)  │◀── Business workspace
                 └──────────────────────────────────────────────────────┘    (Next.js /business, Expo workspace)
```

- **Customer app:** Expo (primary). The Next.js public pages remain a lightweight storefront/SEO channel, not a second product.
- **Business workspace:** Next.js (exists) + the Expo workspace screens (exist). Nav is generated from the business's vertical + enabled modules.
- **Admin:** Next.js `/admin` (exists), extended with role permissions, categories, flags, countries, fees.
- **Edge Functions (new):** payment webhooks, reminder dispatch (cron), push delivery, order capacity jobs. Privileged keys live only there and in server actions, never in client bundles.
- **Config-driven modules:** a single registry (today `src/lib/onboarding/registry.ts`) moves to the database (`industry_modules`) so categories/fields/tools are data, editable in admin.

### Multi-country
`countries` (code, currency, default timezone, locale, enabled flag, payment providers). `businesses.country_code` + `currency` (columns `timezone`, currency already exist per row). `src/config/locale.ts` (hard-coded PHP/Manila) becomes a lookup. Payments go through a provider interface: PayMongo (PH, exists), Stripe Connect (CA, later). Money stays integer minor units everywhere.

---

## 3. Database design

### 3.1 Mapping the spec's entities onto what exists
| Spec entity | Plan |
|---|---|
| users, customer_profiles | `auth.users` + `profiles` (exists). Customer extras (planner prefs, home location) go in `profiles` columns or `customer_profiles` 1:1. |
| businesses | exists; add `country_code`, `currency`, `vertical` (done). |
| business_locations | **new**; today one address on `businesses`. Create now with one primary row per business (backfill), so multi-location is additive later. |
| business_categories | exists (beauty-flavoured rows). Add `vertical` + `sort_order`, seed food/shop/service categories; managed in admin. |
| industry_modules | **new**: `(key, vertical, name, enabled_by_default)`; `business_modules(business_id, module_key, enabled)` records the tools a business has (booking, menu, ordering, reservations, catalog, quotes…). |
| business_employees | exists as `staff_members` (+ `staff_schedules`, time off). Keep names; expose to non-beauty verticals when needed. |
| products / services | `products` new (done), `services` exists. `menu_items` new (done). |
| availability / business_hours | `business_hours`, `blocked_dates`, `staff_schedules` exist. Add `pickup_windows` for order verticals. |
| orders / order_items | exist (done); extend for arrival-aware ordering (3.3). |
| bookings | **`appointments`** *is* the booking table. Keep the name; document the equivalence (renaming 30+ functions/policies is risk without benefit). |
| reservations | **new** (restaurant tables / party size / time slot). |
| service_requests | **`quote_requests`** (done); rename later only if needed. |
| payments | exists but appointment-only → generalise (3.2). |
| refunds | **new**. |
| notifications | exists (+ `push_tokens`). |
| reviews | exists (`reviews`, verified-review logic); extend to orders/reservations. |
| planner_activities | **a view, not a table** (3.4). |
| subscriptions | exists (+ `plans`, `plan_features`). |
| feature_flags | **new** (key, enabled, scope country/business/percentage). |
| business_applications | exists; add a `listing jsonb` payload so the onboarding draft (items, availability, vertical) is reviewed and applied on approval. |

### 3.2 Three transaction types, one payment layer
`appointments` (bookings), `orders`, `reservations` stay **distinct tables** (different states and data) but share: `customer_id`, `business_id`, `currency`, `total_minor`, `status`, and one `payments` table.

```sql
alter table payments
  alter column appointment_id drop not null,
  add column order_id uuid references orders(id),
  add column reservation_id uuid references reservations(id),
  add constraint payments_one_target check (num_nonnulls(appointment_id, order_id, reservation_id) = 1);

create table refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments(id),
  amount_minor integer not null check (amount_minor > 0),
  reason text, status text not null default 'pending',   -- pending|succeeded|failed
  provider_ref text, created_by uuid, created_at timestamptz default now()
);
```
No fake payments: until a provider is wired for orders, orders are **pay at pickup** and say so (current behaviour).

### 3.3 Arrival-aware ordering
```sql
create table order_settings (
  business_id uuid primary key references businesses(id) on delete cascade,
  default_prep_minutes int not null default 15,
  max_active_orders int,                 -- null = unlimited
  max_orders_per_window int,             -- throttles incoming orders
  accepting_orders boolean not null default true,   -- the "pause" switch
  pause_until timestamptz,
  pickup_window_minutes int not null default 15
);
alter table orders
  add column eta_at timestamptz,                 -- customer's estimated arrival / pickup time
  add column promised_ready_at timestamptz,      -- business-confirmed ready time
  add column delay_minutes int not null default 0,
  add column accepted_at timestamptz, ready_at timestamptz, collected_at timestamptz;
```
`place_order` additionally enforces: not paused, `eta_at` inside opening hours and ≥ prep time away, capacity (`max_active_orders`, per-window limit). Business can **accept or adjust** prep time (`set_order_status` / new `adjust_order(p_order, p_ready_at)`), which notifies the customer. Nothing starts "immediately" unless the business chooses.

### 3.4 Planner
`planner_items` **view** (security_invoker) unions the customer's `appointments`, `orders` (with `eta_at`/`promised_ready_at`), `reservations` and `quote_requests` with a preferred date, normalised to `(kind, ref_id, business_id, starts_at, ends_at, status, title, location)`, plus `planner_custom_items` for things customers add themselves. One source of truth → no sync bugs. Conflict detection = overlapping/tight `starts_at` ranges (computed in the client first; travel time from the maps provider later). Reminders: a scheduled Edge Function reads upcoming items and inserts `notifications` + sends Expo push.

### 3.5 Reservations (restaurants)
`reservations(id, business_id, customer_id, party_size, starts_at, duration_minutes, status, note)`, `reservation_settings(business_id, slot_minutes, max_party, capacity_per_slot)`. Capacity check inside a `reserve()` RPC (atomic, like `place_order`).

### 3.6 RLS principles (unchanged from today)
Deny by default; public reads only published business data; customers own their rows; members/owners/managers act on their business via `has_business_role`; all multi-step writes go through `SECURITY DEFINER` RPCs that re-check identity; no client write policy on money or status columns where a function exists.

---

## 4. Folder structure (additions only)

```
src/
  app/
    page.tsx                    UNIFAI home (exists)
    hygieia/                    beauty landing (exists)
    unifai/                     discovery + ordering (exists) → later /discover, /plan, /orders
    business/                   workspace (exists); [id]/ nav is module-driven
    admin/(console)/            + categories, flags, countries, fees, subscriptions
  components/{unifai,onboarding,business,ui}/
  lib/
    onboarding/                 registry, validation, repository seam (exists)
    unifai/                     discovery, ordering, planner reads
    modules/                    (new) module registry loader (DB-backed)
    payments/                   provider interface; paymongo (exists), stripe (later)
    country/                    (new) per-country locale/currency/timezone
mobile/
  app/(tabs)/                   Home · Discover · My Plan · Orders · Profile  (today: index, discover, explore, bookings, studio, account)
  app/b/[slug]/                 business profile; sections by vertical
  src/lib/                      shared data layer; unifai.ts (new)
supabase/
  migrations/                   one file per change (current convention)
  functions/                    (new) webhooks, reminders, push
docs/                           this file + per-phase plans
```
**Decision needed:** types/registry/validation are currently duplicated or web-only. Propose a small `shared/` folder (types + registry) imported by web and mobile through a TS path alias before Phase 3, rather than a full monorepo tool.

---

## 5. How HYGIEIA fits into UNIFAI

HYGIEIA is **the beauty vertical**, not a separate product.
- Data: beauty businesses are `businesses` with `vertical = 'beauty'`; services, staff, portfolios, inspiration, AI Studio, deposits are *beauty modules* and stay exactly as they are.
- UI: UNIFAI is the shell and the brand (`/`, app home, shared account). The Beauty category opens HYGIEIA's experience (inspiration gallery, artist profiles, AI Studio, booking). "Powered by HYGIEIA" appears on beauty listings; `/hygieia` remains its marketing page.
- Accounts: one account across everything (already true — `auth.users` + `profiles`); the business workspace is the same for all verticals with module-driven navigation.
- Existing beauty functionality is preserved: no table renames, no API changes; the beauty-only filter shipped to HYGIEIA screens keeps them clean.

---

## 6. MVP (first shippable slice)

**MVP = finish Phase 1 (UNIFAI Core) + one complete non-beauty vertical (Food pickup).** Rationale: ordering already exists end to end up to the database; Food is the differentiator (arrival-aware) and the best proof of the universal model.

1. Wire onboarding to Supabase: `business_applications.listing`, submit via the existing workflow, admin approval creates business + vertical + catalog + hours.
2. Admin: category management, role permissions, approval for all verticals (with per-vertical verification requirements).
3. Unified branding on auth/account/workspace (UNIFAI shell, HYGIEIA for beauty).
4. Customer Orders tab + order tracking; business Orders (exists) with arrival-aware controls (3.3).
5. Notifications + push for order status.
6. Payments for orders: decision needed (below). Default: pay at pickup, then PayMongo checkout reusing the existing provider code.

Out of the MVP: reservations, shopping inventory sync, services scheduling, planner, Stripe/Canada.

---

## 7. Phased plan (maps to the spec's roadmap)

| Phase | Scope | Key deliverables | Mostly exists? |
|---|---|---|---|
| 1 — UNIFAI Core | accounts, business registration, categories, listings, admin foundations | onboarding wired to Supabase; admin categories/roles/flags/countries; `business_locations`, `industry_modules`, `feature_flags`, `countries` migrations; unified branding | ~50% |
| 2 — HYGIEIA | beauty catalogs, staff, portfolios, booking, schedules | re-home under UNIFAI nav; module-driven workspace | ~90% |
| 3 — UNIFAI Food | restaurant listings, menus, orders, prep status, pickup, reservations | arrival-aware ordering (3.3), `reservations` + `reserve()`, menu manager, mobile ordering, push | ~30% |
| 4 — UNIFAI Shop | products, reservations, inventory, collection scheduling | product manager, stock rules, collection windows, optional inventory import | ~25% |
| 5 — UNIFAI Services | listings, requests, estimates, appointments | quote workflow polish, scheduling on `appointments` for non-beauty, staff assignment | ~25% |
| 6 — Smart Planner | unified calendar, reminders, conflicts, locations | `planner_items` view, My Plan tab, reminder job, conflict detection, maps ETA | 0% |

Each phase ends with: migration files + a setup note in `docs/`, loading/empty/error states, RLS tests (extend `supabase/tests`), and no regression to beauty.

---

## 8. Decisions I need from you before Phase 1

1. **Naming:** OK to keep `appointments` = bookings and `quote_requests` = service requests (documented aliases) instead of renaming tables?
2. **Mobile scope:** should the Expo app become the UNIFAI customer app now (rename tabs to Home/Discover/My Plan/Orders/Profile, HYGIEIA content under Beauty), or keep it HYGIEIA until Phase 3?
3. **Web customer ordering:** keep the web storefront as a real channel, or treat web as discovery/marketing only and order only in the app?
4. **Payments for orders in MVP:** pay at pickup only, or PayMongo (GCash/Maya/cards) from the start?
5. **Approval policy:** same document checks for every vertical, or per-vertical requirements (a café needs a business permit/food licence, a nail artist doesn't)? Needs your business/legal input.
6. **Shared code:** approve a `shared/` folder (types + registry) used by web and mobile?
7. **Launch country config:** Philippines only (PHP, Asia/Manila, English) for MVP, with the `countries` table in place for Canada later?

Also pending from earlier work: apply `20261207000003_ordering.sql` in the Supabase SQL editor, and decide whether to commit/PR the ordering + UNIFAI-home changes on `unifai-ordering-quotes`.
