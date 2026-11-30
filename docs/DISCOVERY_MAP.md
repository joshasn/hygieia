# Discovery map and business location privacy

**Customer:** Discover has a List / Map switch. Search, category, distance, price, rating, open now and availability filters are one shared
state, so both views always agree. Both call `nearby_businesses()`; the map sends the visible bounds (max 60 pins, "Search this area"),
the list pages 20 at a time.

**Location permission** is requested only when the customer taps "Use my current location" or the locate button. If denied, the map and list
keep working: search a place (phone geocoder) or pick a city.

**Business:** Business Workspace > Business Location (permission `manage_business_settings`): address search, draggable pin, privacy:
exact / approximate (deterministic 300 to 600 m offset) / address after booking. A home-based business can only be made public by the owner.
Nothing is on the map until the owner chooses (default `hidden`).

## Database (migration 0012)
- New `businesses` columns: `formatted_address`, `location_visibility`, `is_home_based`, `location_updated_at`. Existing `latitude`, `longitude`, `street_address`, `barangay`, `city_municipality`, `province` reused.
- `street_address`, `latitude`, `longitude`, `formatted_address` are **no longer selectable** by app users (column privileges). They are read only through:
  `get_business_location` (members), `business_public_location` (public, respects visibility), `booking_location` (the booked customer).
- Index `businesses_public_geo_idx` (partial btree on lat/lng) for viewport/radius queries; haversine distance.
- Test: `supabase/tests/business_map.sql` (27 checks, rolled back).

## Map keys
Expo Go and iOS use Apple Maps / Expo Go's maps: no key. For a native Android build set `GOOGLE_MAPS_ANDROID_API_KEY` (read by `mobile/app.config.js`, never committed).
In Google Cloud restrict it to **Android apps** (package name + SHA-1) and **Maps SDK for Android** only. Geocoding uses the phone's built-in geocoder, so no geocoding key ships in the app.

## Limits
Availability filters run real slot generation (first 5 services per business, up to 14 days) and require sign-in. Sorting by distance uses the public (possibly approximate) pin.
