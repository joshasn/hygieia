# HYGIEIA Inspiration — Implementation Plan

Status: proposal. Nothing below has been built yet except what is listed under "Already in place".

## 1. What exists today (inspected)

| Area | Finding |
|---|---|
| Schema | `inspiration_categories`, `inspiration_styles`, `inspiration_media` are **per-business** (`business_id NOT NULL`). Migration `20261128000001` added `is_published`, `tags`, and `inspiration_style_services` (style → same-business services). RLS: public sees published rows of published businesses; members see all. |
| Storage | One public bucket `business-media`, writes limited to business members by folder `<businessId>/…`. No private bucket exists. |
| Permissions | `has_perm(business, 'manage_portfolio')` already exists; staff role has no publish right. `is_admin()` exists. |
| Booking | `appointments` (+ instant-booking RPCs, concurrency protection). No reference-image link. |
| Web business | `/business/[id]/inspiration` (categories, styles, publish, upload) and staff "My Profile". |
| Mobile | Business: `w/[id]/inspiration.tsx`. Customer: `(tabs)/inspiration.tsx` is a flat 2-column list with no search, detail, saves or boards. |
| Web customer | No inspiration page. |
| AI / vectors | No AI provider integration. No `pgvector` migration. Not verified whether the extension is enabled on the live project. |

## 2. Architecture decisions (extend, don't duplicate)

1. **Portfolio post = existing `inspiration_media`** (one image/video). Add columns: `media_type`, `title`, `description`, `staff_user_id`, `linked_service_id`, `status` (`draft | pending_review | changes_requested | published | rejected | archived`), `published_at`, `thumb_path`, `rights_confirmed_at`, `rights_confirmed_by`. Existing `is_published` is kept in sync from `status` so current mobile/web code keeps working. Styles remain as groupings.
2. **Platform taxonomy**: make `inspiration_categories.business_id` nullable; add `parent_id`, `slug`, `is_active`, `platform_category_id` (a business category may map to a platform one). Platform rows (`business_id IS NULL`) are admin-managed and seeded with the Nails/Lashes/Hair/Brows/Beauty/Tattoos tree. No hardcoded lists in the UI.
3. **Customer data** (new, all RLS `auth.uid()`-scoped, private by default): `inspiration_boards`, `inspiration_board_items`, `customer_references` (private bucket `customer-references`, signed URLs only), `inspiration_requests`, `booking_references` (appointment ↔ post/reference, readable by that business + assigned staff only).
4. **Review workflow**: `inspiration_reviews` (history of submit/approve/reject/request-changes) + a per-business setting for who may publish; staff submissions always enter `pending_review`; RPCs `submit_post`, `review_post` enforce it server-side. Notifications reuse the existing notifications table.
5. **Events**: `inspiration_events` (view, save, share, search_appearance, service_click, profile_click, booking_started, booking_confirmed) with pseudonymous per-user rows and no free-text/PII. Conversion is only counted when `booking_references` ties a confirmed appointment to a post.
6. **Moderation**: `content_reports` + `moderation_actions` audit table; admin console page under `/admin`.
7. **Matching** (modular): `embedding_provider` interface on the server; `inspiration_embeddings(post_id, model_version, embedding vector(N))` with an HNSW index; embeddings are generated once at publish/update in a server action, never on gallery load. Search RPC filters `status = 'published'` + published business + optional radius **before** ranking. UI copy: "Similar styles / portfolio matches", never "exact match".
8. **Booking**: no new booking engine. The existing booking flow gains an optional "attach inspiration" step that writes `booking_references` after the existing RPC succeeds, so payment failure or double-booking rejection never leaves orphan references.

## 3. Delivery phases (each verified before the next)

| # | Deliverable | Verification |
|---|---|---|
| 1 | Migration A: taxonomy + post columns + status + seed categories; public browse/search RPC with pagination | SQL test file under `supabase/tests`; anon can't read drafts |
| 2 | Customer discovery (mobile tab + web `/inspiration`): masonry grid, categories, search, detail page with honest provenance labels | typecheck/lint, signed-out browse |
| 3 | Boards + saves + private reference uploads (private bucket, signed URLs, 5 MB / JPG-PNG-WebP, rate limit) | RLS tests: user B cannot read user A's boards/refs |
| 4 | Business portfolio management upgrades (status, staff, service link, rights confirmation, dashboard counts) | permission tests per role |
| 5 | Staff submissions + approval queue + notifications | staff cannot publish; history recorded |
| 6 | Embeddings + similar-style search (needs provider key) | isolation + draft-exclusion tests |
| 7 | Find This Look Near Me (manual or permitted location; coarse distance only) **(built: see `NEAR_ME_PLAN.md`)** | no precise location stored/exposed |
| 8 | Booking integration (`booking_references`) **(built: see `BOOKING_REFERENCES_PLAN.md`; 47 SQL checks pass)** | double-booking / failed payment tests |
| 9 | Analytics + moderation/admin + reporting **(built: see `ANALYTICS_MODERATION_PLAN.md`; 61 SQL checks pass)** | counts reconcile with raw events |

## 4. Decisions needed from you before Phase 6

- **Embedding provider.** Anthropic's API has no image-embedding endpoint, so matching needs a separate provider (e.g. Voyage multimodal, OpenAI/Cohere, or a self-hosted CLIP). The key stays server-side only. Until chosen, Phase 6 stays unbuilt rather than faked.
- **pgvector** must be enabled on the Supabase project (Dashboard → Database → Extensions); I'll confirm before the Phase 6 migration.
- **Sponsored placement**: out of scope unless you want it; if added it will be labelled.

## 5. Risks

- Rewriting `is_published` semantics could hide existing public content; migration A backfills `status = 'published'` for rows already published.
- Making `business_id` nullable on categories requires re-checking the existing write policies so business owners can never edit platform rows.
- Tattoo content and identifiable clients need the rights/consent confirmation and report flow in the first public release, not later.
