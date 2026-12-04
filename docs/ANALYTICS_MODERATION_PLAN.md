# Phase 9: analytics, moderation and reporting

Goal: businesses see honest engagement numbers for their portfolio; customers can report a post; HYGIEIA admins can take down content.
Nothing here changes the booking engine, discovery ranking or what is public.

## Analytics (`inspiration_events`)
| Topic | Decision |
|---|---|
| Client-recorded events | `view`, `share`, `service_click`, `profile_click`, `search_appearance` only. No free text, no location, no search terms. |
| Derived, never client-recorded | **Saves** = rows in `inspiration_board_items` (counts only, never whose boards). **Bookings started / confirmed** = `booking_references` joined to `appointments`, so a conversion exists only when a real booking carries the post. References of cancelled/expired/unpaid bookings are purged (Phase 8), so they stop counting. |
| Who is recorded | Signed-in customers only (pseudonymous: the row holds a user id that no API returns; businesses get counts and a distinct-viewer count). Signed-out traffic is not recorded, so numbers are a lower bound. Members of the post's own business are ignored. |
| Abuse limits | Same user + post + type is counted once per 30 min; max 50 posts per call; 600 events per user per hour. Only published posts of published businesses. |
| Table access | RLS on, no policies, no grants: reads and writes only through SECURITY DEFINER RPCs. Cascades on user deletion. |
| Who sees numbers | `view_operational_analytics` (owner/manager) sees every post; other members see only posts they authored. Everyone else: forbidden. |
| Reconciliation | `post_analytics` counts straight from raw rows in the window; tests compare each column with the raw tables. |

## Reports and moderation
| Topic | Decision |
|---|---|
| Reporting | Signed-in customers, published posts only, reason from a fixed list plus optional details (500 chars), 10 reports/day, one open report per person per post. Members of the post's business can't report their own post. The business never learns who reported. |
| Admin queue | `admin_report_queue` (admins only) groups open reports per post with counts and reasons. |
| Actions | `moderate_post`: `take_down` (note required) sets the post to `rejected` and a `moderation_hold`; `dismiss` closes reports; `restore` clears the hold and returns the post to `draft`. Every action is written to `moderation_actions`; the business team and author are notified. |
| Hold | While `moderation_hold` is set the post can't be published, and only an admin acting through `moderate_post` can change the flag, so owners can't undo a takedown by editing the row. |

## Out of scope
Automatic takedowns, appeals workflow, per-day time series, exports.
