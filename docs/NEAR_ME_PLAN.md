# Phase 7: Find This Look Near Me

Goal: after a customer searches by photo or description (or opens a post), show matching work from businesses **near them**, ranked by how
closely it looks like what they asked for. Builds on the OpenCLIP search (`docs/OPENCLIP_PLAN.md`) and the business map privacy rules
(`docs/DISCOVERY_MAP.md`). Nothing here adds a new table.

## Decisions
| Topic | Decision |
|---|---|
| Customer location | Used only for the request. **Never stored or logged.** Sent in the request body (never a URL), rounded to 2 decimals (about 1 km) on the phone, and rounded again in the database. |
| Source of location | Phone permission only when the customer taps "Near me". If denied, they pick a city from a list. The search keeps working without a location. |
| Business location | Only the **public pin** is used (`_public_pin`): exact or approximate. Businesses set to `hidden` or `after_booking` never appear in near-me results, and no business coordinates are returned. |
| Distance shown | Coarse only: rounded **up** to a whole kilometre ("within 3 km"). |
| Ranking | Filter by radius first (`1..50 km`, default 10), then rank by visual similarity. Same visibility rules as the rest of search (published post, published active business). |
| Hosting | The search runs in the AI service (needs the model for photos and text) and calls one new database function. The phone feature stays hidden until `EXPO_PUBLIC_AI_URL` is set, as today. |

## Work
1. Migration `20261128000007_look_near_me.sql`: `search_inspiration_near(...)`.
2. SQL test `supabase/tests/look_near_me.sql`.
3. AI service: optional `lat`, `lng`, `radius_km` on `/search/text` and `/search/image`, validated, coordinates never logged. Tests.
4. Mobile: "Near me" control with radius and city fallback on the Inspiration search results, distance on each card.
5. Docs.

## Verification
SQL: radius filter applies before ranking, hidden / after-booking / unpublished businesses excluded, drafts excluded, distance coarse,
no coordinates in the result shape, nearby customer positions give identical results. Service: validation and no coordinates in logs. Mobile: typecheck.

## Status
Built and verified: migration applied live; `supabase/tests/look_near_me.sql` 17 checks pass; AI service tests pass (55 passed, 1 skipped); mobile typechecks.
Not yet tested on a phone, and the feature stays hidden in production until the AI service is hosted and `EXPO_PUBLIC_AI_URL` is set.
Not built: a "near me" button on a single post's detail screen (the same function can serve it later).
