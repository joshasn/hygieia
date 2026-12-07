# Personalization, Design-to-Booking and History: audit and plan

Status: Phases 1-4 built. Phase 4 migration (verified reviews) written and validated in a rolled-back run, not yet applied.

## 1. What already exists (reuse, do not rebuild)

| Need | Already in the repo |
|---|---|
| Saved inspiration | `inspiration_boards`, `inspiration_board_items`, `save_post_to_board`, SaveSheet, web save action |
| Saved AI designs | `ai_studio_generations` (customer, category, prompt, input/output paths, created_at), `ai_studio_saved_designs`, `ai_studio_sessions`, gallery and refine flow |
| Private references | `customer_references` + private `customer-references` bucket, signed URLs |
| Booking references | `booking_references` (posts, references, AI designs), `attach_booking_references`, `shareWithBooking`, purge on cancel |
| Pre-appointment preferences | `appointment_preferences`, `business_preference_options`, form, summary, review, internal notes (commit `e46b0d01`) |
| Matching | `browse_inspiration` (category, text on style/tags/service), `similar_inspiration` (OpenCLIP embeddings, `inspiration_embeddings`), `nearby_businesses` (price, rating, distance, availability), client-side `findProsForLook` |
| Portfolio management | business `portfolio` workspace, `inspiration_media` with status, category, style, tags, linked service, staff attribution, approval and publish |
| Favourites | `favorites` (businesses) |
| Recently viewed | on-device only (`recent-posts`) |
| History | Bookings tab "Completed" bucket and booking detail screen |
| Reviews | `reviews` table |
| Profile | `profiles` (name, phone), Account tab |

## 2. Gaps

1. **My Style** has no storage and no screen.
2. **AI Studio** only generates for Nails (`ai_studio_categories`: hair, lashes, tattoos are inactive). Generation has no "Find a professional" button.
3. **Design-to-Booking** works from Inspiration posts only. Not from saved items, AI designs, or My Style. Results do not show service price and duration per matching service, portfolio thumbnails, or availability. No consent prompt before sharing a reference.
4. **Matching** runs on the phone from several calls. It needs one server function so results are consistent, cheap, and explainable ("Similar style", "Matching category", "Offers this service").
5. **History** has no per-appointment detail of preferences and references, no Book Again, no "save to My Style", and no review prompt (to verify).
6. **Personalization** home ordering uses favourites and recent views only. It should also use My Style, only if the customer allows it.

## 3. Proposed migration plan (one small migration per phase)

**Phase 1: matching (no new tables)**
- `match_professionals(p_post uuid default null, p_generation uuid default null, p_category text, p_lat, p_lng, p_radius_km, p_limit, p_offset)`: SECURITY INVOKER, so RLS keeps it to published businesses. Returns one row per business: reasons (`similar_style`, `matching_category`, `relevant_portfolio`, `offers_service`), up to 3 portfolio image URLs, up to 3 matching services (name, price, duration), rating and review count, distance, accepting-bookings flag. Uses embeddings only when the post has one; otherwise category and tags. No external AI call.
- Optional `professional_matching_events` is NOT proposed: `inspiration_events` already records views, clicks and bookings started.

**Phase 2: conversion (no new tables)**
- Reuse `attach_booking_references` / `shareWithBooking`. Add a consent step in the booking screen (text only: "Share this image with <business>?"). Consent is recorded by the act of attaching, as today.
- Entry points added in the app only.

**Phase 3: My Style**
- `customer_style_profiles` (PK `user_id`): `categories text[]`, `colors text[]`, `styles text[]`, `attributes jsonb` (per category: shape, length, finish, mapping, etc., validated against the same catalog as preferences), `use_for_personalization boolean default true`, timestamps.
- RLS: owner only (select/insert/update/delete). No access for business or admin roles.
- RPCs: `get_my_style()`, `save_my_style(...)`, `clear_my_style()` (deletes the row). Validation of lengths and enums in SQL.
- Saved inspiration, AI designs, favourites and previous appointment styles are read from existing tables. "Save completed look to My Style" adds the post/reference/generation to a board named "My Style" (reuses boards, no new table).
- Recently viewed stays on-device, with a clear button.

**Phase 4: history**
- No new table. `get_my_appointment_history(p_limit, p_offset)` returns completed appointments with business name (kept even if the business or staff later left, through the existing snapshot columns), service, paid price, preferences and the customer's own references. Completed-work photos only appear if a sharing mechanism exists; none does today, so that line will be shown only when one is added.
- Book Again opens the existing booking screen with the service pre-selected and the saved preferences pre-filled as an editable draft. Time, price and availability are always re-fetched.

## 4. Security
- All new tables owner-only RLS; RPC execute revoked from anon.
- Private images stay in `customer-references` / `ai-studio` buckets, signed URLs only.
- No customer image is ever written to `inspiration_media`.
- Personalization is off if `use_for_personalization` is false, and My Style never stores sensitive characteristics (the catalog has none).

## 5. Costs
- No new paid services. Matching reuses the existing OpenCLIP service only where already deployed.
- Enabling AI generation for hair, lashes and tattoos would raise image-generation spend; it is a settings change, not part of this plan unless you want it.

## 6. Order of work
1. Phase 1 `match_professionals` + results screen reachable from Inspiration, saved items and AI designs.
2. Phase 2 consent step + entry points.
3. Phase 3 My Style screen and personalization.
4. Phase 4 history and Book Again.
