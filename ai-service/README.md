# HYGIEIA AI service (OpenCLIP visual search)

A small FastAPI service that turns portfolio photos and search text into OpenCLIP vectors (`ViT-B-32` / `laion2b_s34b_b79k`, 512 dimensions)
and runs similarity search against Supabase (`pgvector`). The mobile app calls it for "Search by photo" and "Search by look".

```
upload (existing flow) -> inspiration_media row -> DB trigger queues a job (inspiration_embeddings, status=pending)
worker (this service)  -> claims job -> downloads image from the project's public storage -> embeds -> stores vector (status=ready)
app                    -> POST /search/image | /search/text (signed-in user) -> embed query -> search_inspiration_by_embedding RPC
app                    -> similar_inspiration RPC directly (uses the post's stored vector; no AI service call)
```

Only **published posts of published businesses** can ever be returned (enforced in the database function, not here).
Uploads are never blocked: the trigger only writes a small queue row.

## Setup (local)

Requirements: Python 3.11+ (tested on 3.12). First run downloads ~600 MB of model weights to the Hugging Face cache.

```bash
cd ai-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env        # then fill in the values below
```

1. Apply the database migration `supabase/migrations/20261128000006_inspiration_embeddings.sql` (enables `pgvector`, creates the table, trigger and RPCs).
2. Fill in `ai-service/.env` (git-ignored).
3. Run the API with the background worker in the same process (cheapest option):

```bash
set -a; . ./.env; set +a
WORKER_ENABLED=1 .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Port 8000 may be taken by other tools; use any free port. Or run the worker on its own: `.venv/bin/python -m app.worker` (loop) / `--once`.
4. Point the mobile app at it: `EXPO_PUBLIC_AI_URL=http://<host>:8001` in `mobile/.env`. A phone cannot reach `localhost`; use your LAN IP or a hosted URL.
   Leave it empty to hide visual search in the app.

## Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SUPABASE_URL` | yes | | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | for the worker | | **Secret.** Lets the worker claim/complete jobs. Only ever in this service's environment; never in the web or mobile apps. |
| `SUPABASE_PUBLISHABLE_KEY` | for search | | The public (anon) key. Search and sign-in checks use it, so they see only what any visitor could. |
| `WORKER_ENABLED` | no | `0` | `1` runs the embedding worker inside the API process. |
| `WORKER_BATCH` / `WORKER_IDLE_SECONDS` | no | `5` / `10` | Jobs per cycle / sleep when the queue is empty. |
| `INTERNAL_API_KEY` | no | empty | Guards the raw `/embed/*` endpoints (header `X-Internal-Key`). Empty = those endpoints are disabled. Generate with `python3 -c "import secrets;print(secrets.token_urlsafe(32))"`. |
| `CORS_ORIGINS` | no | empty | Comma-separated origins for browser callers. The native app needs none. |
| `ENABLE_DOCS` | no | `0` | `1` exposes `/docs` (development only). |
| `MAX_INFLIGHT` | no | `6` | Concurrent model calls before answering 503. |
| `RATE_TEXT_PER_MIN` / `RATE_IMAGE_PER_MIN` / `RATE_IP_PER_MIN` | no | `30` / `10` / `120` | Per-user and per-IP limits (in memory; correct for one container). |
| `MAX_IMAGE_BYTES` | no | `5242880` | Upload limit (5 MB). Only JPG, PNG, WebP (checked by file signature). |
| `CLIP_MODEL` / `CLIP_PRETRAINED` / `CLIP_DIM` | no | `ViT-B-32` / `laion2b_s34b_b79k` / `512` | Model. The service refuses to start if the model's dimension differs from `CLIP_DIM`. |
| `CLIP_CACHE_DIR`, `TORCH_THREADS` | no | | Weight cache location; CPU threads (0 = torch default). |
| `EXPO_PUBLIC_AI_URL` (mobile) | no | empty | Base URL of this service. |

## API

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /health` | none | `{ "ok": true }` once the model is loaded. |
| `POST /search/text` | signed-in user | JSON `{text, business?, staff?, category?, service?, limit?, lat?, lng?, radius_km?}` |
| `POST /search/image` | signed-in user | multipart `file` + optional `business, staff, category, service, limit, lat, lng, radius_km`. The photo is embedded in memory and discarded. |

**Near me.** Send `lat` and `lng` (both, in the body, never the URL) to rank only work from businesses within `radius_km` (1–50, default 10). The position is rounded to 2 decimals (about 1 km), used for that request only, and never stored or logged. Results carry a coarse `distance_km` (rounded up to whole km); `business` and `staff` filters do not apply to near-me. Only businesses with an exact or approximate public pin appear. See `docs/NEAR_ME_PLAN.md`.

| `POST /embed/text`, `POST /embed/image` | `X-Internal-Key` | Returns the raw vector. Server-to-server only. |

Send `Authorization: Bearer <Supabase access token>`; the service validates it with Supabase Auth (cached 60 s). The publishable key itself is rejected.
Errors: 401 sign in, 413 too large, 415 wrong type, 422 invalid input, 429 rate limited (with `Retry-After`), 503 busy.

## Tests

```bash
.venv/bin/python -m pytest -q                 # service, worker, security (uses the real model; ~1 min)
.venv/bin/python -m pytest tests/quality -q -s   # retrieval quality on your own photos (see tests/quality/README.md)
```

Database tests live in `supabase/tests/inspiration_embeddings.sql` (paste into the Supabase SQL editor; expect `RESULTS (33 checks, 0 failures)`; it rolls back).

## Operations

```sql
select status, count(*) from inspiration_embeddings group by 1;                          -- queue health
select media_id, attempts, last_error from inspiration_embeddings where status = 'failed';  -- permanent failures
update inspiration_embeddings set status='pending', attempts=0, next_attempt_at=now() where status='failed';  -- retry them
```

Jobs retry with exponential backoff (2, 4, 8, 16 minutes) and are marked `failed` after 5 attempts. A job stuck in `processing` for 10 minutes is picked up again.
Replacing a post's image clears the old vector and queues a new job; identical image bytes reuse the stored vector instead of running the model.

### Changing the model or provider

Vectors carry their `model` and `pretrained` values and search only compares vectors from the same model. To move to another provider:
add a class implementing `EmbeddingProvider` (`app/provider.py`); if its dimension is not 512, add a migration changing the `vector(512)` column and
index; then re-queue everything: `update inspiration_embeddings set status='pending', embedding=null, image_sha256=null, attempts=0, next_attempt_at=now();`.
Text and photo vectors must come from the same model.

## Vercel (multi-service project)

`vercel.json` at the repo root defines two services: `app` (the Next.js site, public at `/`) and `ai-service` (this API, public only at `/ai/*`).
Vercel does **not** strip the mount prefix, so the API answers at both `/health` (standalone/local) and `/ai/health` (on Vercel).
The mobile app's `EXPO_PUBLIC_AI_URL` is then `https://<your-domain>/ai`. No service calls another, so there are no bindings.
Set the `SUPABASE_*` / `INTERNAL_API_KEY` variables in the Vercel project (they are shared by services). Known gaps before relying on this:
the CPU torch wheel plus the ~600 MB model exceed Vercel's standard Python size limit (needs Large Functions, beta, or a different host); serverless
functions cannot run the always-on embedding worker (`WORKER_ENABLED` must stay `0`), so a scheduled job that runs the worker would be needed;
cold starts reload the model. None of this has been deployed or verified.

## Deployment and cost

The model needs about 1.5–2 GB RAM on CPU, so free 512 MB tiers will not run it. One small CPU container (roughly $5–15/month on Fly.io, Render or Railway)
with `WORKER_ENABLED=1` is enough to start. The first request after a cold start is slow (model load). Run a single instance: the rate limits are in memory.
Put the service behind HTTPS. Set `SUPABASE_*` secrets in the host's secret store, never in the image. A `Dockerfile` is included; it installs CPU `torch` and `torchvision` together (a mismatched pair breaks open_clip).

### Run locally with Docker (isolated from other projects)
`docker-compose.yml` uses its own project name, container, image and network (all `hygieia-*`), no volumes, host port **8100**, and reads only `ai-service/.env`. From this folder:

```bash
docker compose up --build -d      # first build downloads torch + weights (several GB)
curl http://localhost:8100/health
docker compose down               # stops and removes only the hygieia-ai container and network
```

Point the mobile app at it with `EXPO_PUBLIC_AI_URL=http://<your-mac-LAN-ip>:8100` (a phone cannot use `localhost`). Use `HYGIEIA_AI_PORT=8101 docker compose up -d` if 8100 is taken. Never use `docker system prune` or `down -v` on a machine shared with other projects.

## Limits worth knowing

- CLIP finds **visually similar** work; it is not exact matching and the app says "similar styles". Results depend on photo framing as well as the service shown.
- Tiny catalogues return few results; quality improves with more published work.
- `/search/*` requires sign-in; browsing without an account still works.
