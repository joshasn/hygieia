# AI Studio — setup, testing and costs (Phase 1: Create My Look, nails)

## What is built
- Customer app: `mobile/app/studio/*` (landing, Create My Look, design result with refine/regenerate/versions, history, saved), entry cards on Home and Inspiration.
- Server: `src/app/api/studio/generate` (verifies the user token, then runs `src/lib/studio/engine.ts`) and `src/app/api/studio/status` (reports whether the provider is configured). The provider key exists only on the server.
- Database (migrations `20261128000010_ai_studio.sql`, `20261128000011_ai_studio_inputs.sql`): sessions, generations, saved designs, usage ledger, consent, limits, kill switch, private `ai-studio` bucket, board and booking integration.
- Not built (by design, later phases): Try It On, Hair/Lashes/Tattoos, business-side AI tools, payments/subscriptions, similarity search on generated designs.

## Provider: Cloudflare Workers AI (`@cf/black-forest-labs/flux-2-klein-4b`)
Verified from Cloudflare's changelog: multipart form input (`prompt`, `width`, `height`, optional `input_image_0..3`), fixed 4 steps, up to 4 reference images, REST path `/accounts/{id}/ai/run/{model}`. Refinement passes the previous design as `input_image_0`.

**Not verified:** the exact response shape (the adapter accepts base64 JSON `{result:{image}}` or raw image bytes, and fails safely on anything else), the per-image neuron cost, and your account's free allowance. Third-party sites say 10,000 free neurons/day on every account; confirm on Cloudflare's own pricing page before relying on it. If the free allowance isn't available to you, set `STUDIO_PROVIDER` to another adapter once one exists; the app code does not change.

Known caveat (GitHub issue cloudflare-docs#33336): this model reportedly does not work through AI Gateway; the adapter calls the REST API directly.

### Steps
1. Create a free Cloudflare account. Dashboard → Workers AI → copy your **Account ID**.
2. My Profile → API Tokens → create a token with **Workers AI** permission only. Copy it once.
3. Supabase → Project settings → API → copy the **service_role** key (server only; never in the mobile app).
4. Put these in `.env.local` (web) and in Vercel → Settings → Environment Variables:

| Variable | Where | Meaning |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | web server | lets the server reserve quota, store files |
| `CLOUDFLARE_ACCOUNT_ID` | web server | provider account |
| `CLOUDFLARE_API_TOKEN` | web server | provider token (Workers AI only) |
| `STUDIO_PROVIDER` | optional | default `cloudflare` |
| `STUDIO_MODEL` | optional | default `@cf/black-forest-labs/flux-2-klein-4b` |
| `STUDIO_COST_PER_IMAGE_USD` | optional | estimate recorded per image in the usage ledger (default 0) |
| `EXPO_PUBLIC_API_URL` | mobile | base URL of the web app that serves `/api/studio/*` (e.g. `http://192.168.2.65:3000` for a phone on your Wi-Fi, or your Vercel URL) |

5. Restart `npm run dev` (web) and Expo. `GET /api/studio/status` returns `{"available":true}` once both keys are set; until then the app says AI Studio isn't switched on and no quota is used.

## Limits and switches (data, not code)
- `ai_studio_limits`: free tier = 5 per month, 3 per day. Change with SQL, no deploy: `update ai_studio_limits set monthly_generations = 10 where tier = 'free';`
- Kill switch: `update ai_studio_settings set value = 'false' where key = 'enabled';`
- Turn a category on later: `update ai_studio_categories set is_active = true where slug = 'hair';` (the prompt builder and UI also need that category's workflow).
- Only completed images count. Failed, cancelled or timed-out attempts are free. One generation can be in flight per customer at a time; repeating the same request key never creates or charges twice.

## Test it in Expo
1. Set the env vars above, restart the web server and Expo, reload the app.
2. Sign in as a customer → Home or Inspiration → AI Studio → Create My Look.
3. Describe a design, pick options, accept the one-time consent, Generate. Expect a real image within about a minute, labelled AI-generated.
4. Refine ("Make it more natural"), regenerate, save, add to a board, check Boards shows the design labelled AI-generated.
5. Make a booking, open a design → Share with a business → confirm. Open the booking as the business: the design shows as AI-generated.
6. Delete the design: it disappears from boards and the business's booking view.

## Tests that exist
- `supabase/tests/ai_studio.sql`: 63 checks (isolation, quotas, consent, idempotency, failed-not-charged, boards, booking share, deletion). Run in the SQL editor; expect `RESULTS (63 checks, 0 failures)`.
- `npm run test:studio`: 17 engine tests with a fake provider (validation, prompts, response parsing, failures, cleanup, idempotency).
- Re-run after the migration: `inspiration_boards.sql` (24/24) and `booking_references.sql` (47/47) both pass.
- **Not yet done:** a real call to the provider (needs your keys), and a run on a phone.

## Privacy
Photos and designs are private by default (private bucket, owner-only RLS, signed URLs). A design reaches a business only when the customer shares it with one of their own bookings; deleting the design removes it from there. Shared board links never include AI designs. Consent (version 1) is recorded before the first generation. Provider terms and retention are the provider's; review them before launch.

## Known limitations
- Refinement uses a reference-image edit, so unchanged parts are *usually* but not always preserved; the UI never claims an exact edit.
- Deleting a design removes the file from the client after the database delete; a failure in that second step could leave an orphan file (no cleanup job yet).
- Stuck "processing" rows older than 5 minutes stop blocking the customer but are not auto-marked failed.
- No live AR or camera try-on (removed on purpose; AI Studio is photo-based generation only). No hair/lashes/tattoo workflows, no admin cost dashboard yet.
