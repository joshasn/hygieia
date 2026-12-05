# HYGIEIA AI Studio — Assessment and Plan

Status: Phase 1 (Create My Look, nails) built; see `AI_STUDIO_SETUP.md` for setup, tests and limits. Real provider call and device test still pending (need keys).

## 1. What exists and is reused

| Need | Existing piece | Reuse |
|---|---|---|
| Customer navigation | Expo Router tabs: Home, Discover, Inspiration, Bookings, Account (`mobile/app/(tabs)/_layout.tsx`) | AI Studio is a stack screen group `mobile/app/studio/*`, entered from a card on Home and Inspiration, not a 6th tab (a tab bar of six is too tight). Can be promoted later. |
| Design system | `mobile/src/theme.ts` (`c` colours, `serif`), `ui.tsx` (`Eyebrow`, `Display`, `Button`, `Input`, `Notice`) | Reuse as is. No new tokens. |
| Boards and saves | `inspiration_boards`, `inspiration_board_items` (post **or** customer reference), `mobile/src/lib/boards.ts` | Generated designs become a third kind of board item. |
| Private photos | Bucket `customer-references` (private, `<uid>/…` folder RLS, 5 MB, jpeg/png/webp), `uploadReference` | Same pattern for new private buckets `ai-studio-inputs` and `ai-studio-outputs`. |
| Visual match | `inspiration_embeddings` (pgvector 512), `search_inspiration_by_embedding`, `search_inspiration_near`, FastAPI `ai-service` (OpenCLIP, rate limits, JWT) | Generated images are embedded by the same service and matched to published work only. |
| Booking | `create_booking` (idempotent, double-booking safe), `booking_references` (post or private reference, max 5, written after booking succeeds) | No second booking engine. `booking_references` gains a third source: an AI design the customer explicitly shared. |
| Entitlements | `plans` / `plan_features` (business side), data-driven limits | Same idea for customers: a new `customer_entitlements` table keyed by tier, read at generation time. Nothing hardcoded. |
| Moderation and admin | `content_reports`, `moderation_actions`, `/admin/reports` | Extended to AI designs shared with a business; new admin metrics page. |

## 2. What must be created

- Migration `20261128000010_ai_studio.sql`: `ai_studio_sessions`, `ai_studio_generations`, `ai_studio_saved_designs`, `ai_studio_generation_usage`, `ai_studio_consents`, `customer_entitlements` (+ tier rows), private buckets, RLS, SQL tests.
- Generation backend. There are **no Supabase Edge Functions** in this repo and no Python image generation. Two options, both server-side only: (a) new routes in `ai-service` (FastAPI already has JWT verification, rate limits and a worker pattern); (b) Next.js API routes (Vercel has short function time limits). **Recommendation: (a)**, extended with a `provider` interface, because the repo already runs secrets and the job pattern there, and generation is slow.
- Mobile: crop/resize before upload needs `expo-image-manipulator` and `expo-camera` or the existing `expo-image-picker` camera mode (`expo-image-picker` is already installed; camera capture works through it).
- Screens: Studio home, Try It On, Create My Look, result and compare, refine, saved designs, find-a-professional, consent and usage.

## 3. Conflicts and risks

| Risk | Handling |
|---|---|
| **No image-generation provider is configured**, and OpenCLIP cannot generate images. | Build the provider interface and a real adapter, ship **disabled** until a key is set. No fake results. The UI shows "AI Studio is not available yet" when unconfigured. |
| Consent: photos go to a third party. | Explicit, versioned consent stored in `ai_studio_consents`, required before the first upload to the provider. Declining blocks generation. |
| Minors and disallowed content | Age confirmation (18+) in consent; provider safety filters plus a text pre-check; refused generations are not charged. |
| Business must never see private AI sessions. | Business access only through `booking_references` for a design the customer chose to share, via a signed link scoped to that appointment. Original photos are never shared. |
| Hair, lashes and tattoo edits on real faces and skin are harder than nails. | Ship Nails first, then Hair, Lashes, Tattoos behind a per-category flag; label every output "AI-generated preview". |
| Cost abuse | Per-user quota, daily cap, global kill switch, failed generations not charged, idempotency key per request. |
| Breaking existing flows | All changes are additive: new tables, a new `booking_references` nullable column and constraint update done in one migration with tests rerun (47 existing checks must stay green). |

## 4. Provider options (needs your decision)

Prices below come from third-party roundups, not official pages, and conflict between sources. **Verify on each vendor's own pricing page before budgeting.**

| Option | Strengths | Rough cost per edit | Notes |
|---|---|---|---|
| FLUX Kontext (Black Forest Labs, directly or via fal.ai) | Strong at editing a photo while preserving the rest; reference conditioning | about $0.04 (pro) to about $0.07–0.08 (max) | fal.ai gives one API and pay as you go |
| OpenAI gpt-image | Strong instruction following, masks | about $0.01–0.13 depending on quality and size; one source says an older version is being retired | token-metered; confirm the current model name |
| Google Gemini image | Good conversational editing, fast | about $0.07–0.15 | Different safety rules; check regional availability |

Sources: [AI image model pricing roundup](https://invideo.io/blog/ai-image-model-pricing/), [FLUX Kontext pricing](https://tokenmix.ai/blog/flux-kontext-image-api), [fal.ai image editing](https://fal.ai/learn/tools/ai-image-editing-tools), [per-image price comparison](https://aiapiprices.com/ai-image-api-pricing/).

Recommendation: start with **FLUX Kontext through fal.ai** (best fit for "change this on my photo and keep the rest"), behind the interface so another provider can be swapped in. Budget about 4 to 8 US cents per generation until real usage is measured. A free tier of, say, 5 to 10 generations a month per customer costs about 20 to 80 cents per active customer per month at those rates; set the real numbers in `customer_entitlements`.

## 5. Delivery stages

| # | Deliverable | Verification |
|---|---|---|
| 1 | Migration, buckets, RLS, entitlements, consent; SQL tests | Rolled-back SQL test file; other users cannot read sessions, files or designs |
| 2 | `ai-service` generation endpoint: provider interface, fal.ai adapter, validation, quotas, usage ledger, idempotency, timeouts, no charge on failure | pytest with a fake provider; real call only after a key is set |
| 3 | Studio home + Create My Look (Nails first), refinement chain, save to boards | Typecheck; device test |
| 4 | Try It On (Nails first): upload, crop, consent, compare slider | Device test |
| 5 | Hair, Lashes, Tattoos workflows | Per-category review of outputs |
| 6 | Find a Professional: embed design, match published work with distance, services, prices, rating, slots; attach to booking | Extend booking_references tests |
| 7 | Business view of shared design, admin metrics, deletion controls, cleanup job | Permission tests |

## 6. Decisions

- **Scope (decided):** Nails first, both Try It On and Create My Look. Hair, Lashes and Tattoos follow.
- **Free tier (decided):** 5 generations per customer per month, stored in `customer_entitlements`.
- **Provider (open):** the user asked for the best free provider. Findings: there is no dependable free production image-editing API. Reports conflict on whether Gemini's image models have a free API tier (a Google forum reply says the 2.5 Flash Image model is not on the free tier; third-party blogs claim a small daily quota; "limit: 0" errors are reported). Free credits at fal.ai and Hugging Face were not verified. Plan: build the provider interface and a fake provider first, then test a free Gemini key; if it returns limit 0, use fal.ai FLUX Kontext pay-as-you-go with a small prepaid balance. Sources: [Google AI forum on free tier image generation](https://discuss.ai.google.dev/t/free-tier-api-image-generation/177423), [Gemini image free tier guide](https://blog.laozhang.ai/en/posts/gemini-image-api-free).
