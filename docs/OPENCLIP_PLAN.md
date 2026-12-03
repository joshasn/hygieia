# OpenCLIP visual search: plan (replaces Phase 6 of INSPIRATION_PLAN.md)

Status: stages 1–7 built; see `ai-service/README.md` for setup, env vars and operations. Open items: tattoo/hair/lash quality needs more photos, no web customer page, Dockerfile untested, nothing deployed.

Model: OpenCLIP `ViT-B-32` / `laion2b_s34b_b79k`. Dimension is read from the loaded model at start-up and checked against the DB column (expected 512).

## 1. Inspection findings and conflicts

| Item | Finding | Resolution |
|---|---|---|
| Portfolio post | `inspiration_media` already has business_id, staff_user_id, linked_service_id, platform_category_id, style_id, status, image_url, tags | No new post table. Embeddings reference `inspiration_media.id`. |
| Duplicates | Business, staff, service and category are already columns of the post | Do NOT copy them into the embedding table (they would go stale). Search joins to the post. |
| Visibility | Draft, pending, archived and unpublished-business posts must never match | Search RPCs reuse the same rule as `browse_inspiration` (status = published, business published). |
| Image location | Public bucket `business-media`, URL stored in `image_url`; path starts with `<businessId>/` | The worker derives the storage path from the URL and downloads with the service role. |
| Extension | No pgvector migration exists; not confirmed enabled on live project | Migration runs `create extension if not exists vector`. If the project refuses, enable it under Database, Extensions. |
| Old plan | INSPIRATION_PLAN.md Phase 6 assumed a paid hosted provider and `inspiration_embeddings(post_id, model_version, vector(N))` | Same table name kept, now with exact model and weights columns. Provider stays swappable. |
| Queue | No queue or cron infrastructure | The embeddings table doubles as the job queue (status, attempts, next_attempt_at). No extra service. |
| Python | None in the repo (Python 3.12 locally; torch and open_clip not installed) | New `ai-service/` folder, own virtualenv and Dockerfile. |
| Mobile and web | Mobile gallery and web manager exist; neither has a search box that accepts an image | Add to existing screens (a "Search by photo" button and a text-query fallback), no redesign. |

## 2. Design

**Tables (one migration):** `inspiration_embeddings(media_id PK→inspiration_media on delete cascade, model text, pretrained text, dim int, embedding vector(512), image_sha256 text, status pending|processing|ready|failed, attempts int, last_error text, next_attempt_at, updated_at)`. HNSW index on `embedding vector_cosine_ops`, partial on status = ready.

**Automatic processing:** a trigger on `inspiration_media` insert, or on a changed `image_url`, upserts a `pending` row and clears the old vector. The upload path is untouched, so uploads never block. The Python worker claims jobs with `claim_embedding_jobs(n)` (service role only, `FOR UPDATE SKIP LOCKED`), downloads the image, and validates type (magic bytes) and size (5 MB). It skips the model if the sha256 matches an existing ready row (no duplicate work), embeds, normalizes, and stores. On failure it retries with backoff, up to 5 attempts, then marks `failed`. A `/jobs/run` endpoint, hit by a scheduler or the in-process loop, drives it.

**Search RPCs** (security invoker, filter before ranking):
`search_inspiration_by_embedding(query vector, business, staff, category, service, limit)` and `similar_inspiration(post_id, limit)`. Both return the same row shape as `browse_inspiration` plus `similarity`. Business-specific, staff-specific and category filters are parameters. Embeddings of unpublished posts are unreadable under RLS.

**Python service (FastAPI):** `/embed/text`, `/embed/image` (query only, nothing stored), `/jobs/run`, `/health`. Verifies the Supabase JWT on user routes, checks business ownership where relevant, and applies a per-user rate limit. `/jobs/run` needs a shared secret. The service-role key exists only in the service environment. The provider is an interface (`EmbeddingProvider`), so Voyage or another model can be added later without a schema change, since model and weights are stored per row.

**Clients:** the mobile gallery gets "Search by photo" (camera/library) and text search that falls back to OpenCLIP when keyword search is thin; the detail page's "Similar styles" switches to `similar_inspiration`. The detail page already links to the business and booking.

## 3. Stages

1. Migration + SQL tests (visibility, RLS, trigger, dedup, retry state).
2. `ai-service/` (model loader, preprocessing, normalization, endpoints, logging). Verify the dimension and that text and image vectors are comparable.
3. Worker + backfill of existing published posts.
4. Search RPCs + clients wired in.
5. Security (JWT, secret, rate limits, size/type validation) and the unauthorized-access tests.
6. Quality tests per category and the failure/duplicate tests.
7. README and env var docs.

## 4. Decisions and risks

- **Hosting.** ViT-B-32 on CPU needs about 1.5 to 2 GB of RAM. Free tiers with 512 MB will not run it. Local for development, then one small CPU container (roughly $5 to $15 a month on Fly, Render or Railway). Scale-to-zero is possible but the first request after idle is slow (model load).
- **Test images.** Quality tests for nails, lashes, tattoos and hair need real photos. I will not invent data. Either you supply a small set (about 5 per category), or I download freely licensed ones, which you approve first.
- **Honesty about results.** CLIP finds visually similar work; it is not exact matching, and the UI says "similar styles".
- **Tattoos.** Rights/consent confirmation already gates publishing; the report flow is still in the Phase 9 backlog.
- **First model download** is about 600 MB and happens on the machine that runs the service.
