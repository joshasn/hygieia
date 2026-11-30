-- Rolled-back test for map discovery + location privacy. Paste into the SQL editor; expect "ERROR: RESULTS (N checks, 0 failures)".
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text; n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if lower(left(ltrim(p_sql), 6)) = 'select' then execute p_sql into v; v := coalesce(v, 'ok'); else execute p_sql; get diagnostics n = row_count; v := 'rows=' || n; end if;
  exception when others then reset role; return 'ERR: ' || sqlerrm; end;
  reset role; return v;
end $f$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000e0'; M uuid := '00000000-0000-4000-8000-0000000000e1'; C uuid := '00000000-0000-4000-8000-0000000000e2'; X uuid := '00000000-0000-4000-8000-0000000000e3';
  biz uuid; far uuid; svc uuid; ap uuid; r text; res text[] := '{}'; n int; d1 double precision; ex_lat double precision := 14.5547; ex_lng double precision := 121.0244;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(M,'m@hygieia-test.invalid','authenticated','authenticated'),
    (C,'c@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by, street_address, city_municipality) values ('t-map','Map Test Salon', true, O, '12 Secret Street', 'Makati') returning id into biz;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-far','Far Away Studio', true, O, 10.3157, 123.8854, 'exact') returning id into far;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, M, 'manager');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '00:00'::time, '23:59'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Gel',80000,60) returning id into svc;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, price_minor)
    values (biz, svc, C, now() + interval '3 days', now() + interval '3 days 1 hour', biz, now() + interval '3 days', now() + interval '3 days 1 hour', 'HYG-MP0001', 'confirmed', 80000) returning id into ap;

  -- privacy: the exact address is not selectable by app users
  r := pg_temp.run_as(X, $q$select street_address::text from public.businesses limit 1$q$);
  res := res || (case when r ~ 'permission denied' then 'PASS  street_address is not publicly selectable' else 'FAIL  street_address leaked <-- ' || r end);
  r := pg_temp.run_as(X, $q$select name::text from public.businesses where slug = 't-map'$q$);
  res := res || (case when r = 'Map Test Salon' then 'PASS  public columns are still readable' else 'FAIL  public columns <-- ' || r end);

  -- default is hidden: no pin
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_require_pin := true) where id = %L$q$, biz));
  res := res || (case when r = '0' then 'PASS  a business that has not opted in has no map pin' else 'FAIL  hidden business shown on map <-- ' || r end);

  -- permissions
  r := pg_temp.run_as(C, format($q$select public.set_business_location(%L, 14.5, 121.0, 'x','x','x','x','x','x','exact')::text$q$, biz));
  res := res || (case when r ~ 'forbidden' then 'PASS  non-members cannot set a location' else 'FAIL  non-member set location <-- ' || r end);
  r := pg_temp.run_as(C, format($q$select count(*)::text from public.get_business_location(%L)$q$, biz));
  res := res || (case when r ~ 'forbidden' then 'PASS  non-members cannot read the private location' else 'FAIL  private location leaked <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','exact')::text$q$, biz) );
  res := res || (case when r in ('ok','') or r !~ 'ERR' then 'PASS  owner can set an exact public location' else 'FAIL  owner set location <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.set_business_location(%L, 40.0, 121.0, 'x','x','x','x','x','x','exact')::text$q$, biz));
  res := res || (case when r ~ 'outside the Philippines' then 'PASS  pins outside the Philippines are rejected' else 'FAIL  out-of-range pin <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.set_business_location(%L, null, null, 'x','x','x','x','x','x','exact')::text$q$, biz));
  res := res || (case when r ~ 'Place a map pin' then 'PASS  a public location requires a pin' else 'FAIL  exact without pin <-- ' || r end);

  -- exact pin is returned as-is
  r := pg_temp.run_as(X, format($q$select (abs(pin_lat - 14.5547) < 0.000001 and abs(pin_lng - 121.0244) < 0.000001)::text from public.nearby_businesses(p_require_pin := true) where id = %L$q$, biz));
  res := res || (case when r = 'true' then 'PASS  exact visibility returns the real coordinates' else 'FAIL  exact coordinates <-- ' || r end);

  -- approximate pin is offset 300-600 m, stable across calls, and never equals the exact point
  perform pg_temp.run_as(O, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','approximate')::text$q$, biz));
  r := pg_temp.run_as(X, format($q$select round((2*6371000*asin(sqrt(power(sin(radians(pin_lat-14.5547)/2),2)+cos(radians(14.5547))*cos(radians(pin_lat))*power(sin(radians(pin_lng-121.0244)/2),2)))))::text from public.nearby_businesses(p_require_pin := true) where id = %L$q$, biz));
  res := res || (case when r ~ '^\d+$' and r::int between 280 and 650 then 'PASS  approximate pin is 300-600 m from the real location (' || r || ' m)' else 'FAIL  approximate offset <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select (select pin_lat::text from public.nearby_businesses(p_require_pin := true) where id = %L) = (select pin_lat::text from public.nearby_businesses(p_require_pin := true) where id = %L)$q$, biz, biz));
  res := res || (case when r = 'true' then 'PASS  approximate pin is stable (cannot be averaged out)' else 'FAIL  approximate pin unstable <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select coalesce(address, 'none') from public.business_public_location('t-map')$q$));
  res := res || (case when r = 'none' then 'PASS  approximate visibility never reveals the street address' else 'FAIL  address leaked under approximate <-- ' || r end);

  -- after_booking: no pin, no address publicly, but the booked customer gets it
  perform pg_temp.run_as(O, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','after_booking')::text$q$, biz));
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_require_pin := true) where id = %L$q$, biz));
  res := res || (case when r = '0' then 'PASS  after-booking businesses are not on the map' else 'FAIL  after_booking on map <-- ' || r end);
  r := pg_temp.run_as(X, $q$select coalesce(lat::text, 'none') from public.business_public_location('t-map')$q$);
  res := res || (case when r = 'none' then 'PASS  public profile has no coordinates after_booking' else 'FAIL  coordinates leaked <-- ' || r end);
  r := pg_temp.run_as(C, format($q$select latitude::text from public.booking_location(%L)$q$, ap));
  res := res || (case when r = '14.5547' then 'PASS  the booked customer receives the address' else 'FAIL  booked customer address <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.booking_location(%L)$q$, ap));
  res := res || (case when r = '0' then 'PASS  other users cannot read a booking location' else 'FAIL  booking location leaked <-- ' || r end);

  -- home-based: only the owner may make the location public
  update public.business_members set permissions = array['manage_business_settings'] where business_id = biz and user_id = M;
  perform pg_temp.run_as(O, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','after_booking', true)::text$q$, biz));
  r := pg_temp.run_as(M, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','exact')::text$q$, biz));
  res := res || (case when r ~ 'Only the owner' then 'PASS  a manager cannot publish a home-based address' else 'FAIL  manager published home address <-- ' || r end);
  r := pg_temp.run_as(M, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','after_booking', false)::text$q$, biz));
  res := res || (case when r ~ 'Only the owner' then 'PASS  a manager cannot clear the home-based flag' else 'FAIL  manager cleared home flag <-- ' || r end);

  -- filters + geography (make it public again, non-home)
  perform pg_temp.run_as(O, format($q$select public.set_business_location(%L, 14.5547, 121.0244, 'x','12 Secret Street','Poblacion','Makati','Metro Manila','NCR','exact', false)::text$q$, biz));
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_min_lat := 14.4, p_max_lat := 14.7, p_min_lng := 120.9, p_max_lng := 121.2, p_require_pin := true) where id in (%L, %L)$q$, biz, far));
  res := res || (case when r = '1' then 'PASS  a bounding box returns only businesses inside it' else 'FAIL  bounding box <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_center_lat := 14.5995, p_center_lng := 120.9842, p_radius_km := 10) where id in (%L, %L)$q$, biz, far));
  res := res || (case when r = '1' then 'PASS  radius filter excludes distant businesses' else 'FAIL  radius <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select round(distance_km::numeric, 1)::text from public.nearby_businesses(p_center_lat := 14.5995, p_center_lng := 120.9842, p_radius_km := 10) where id = %L$q$, biz));
  res := res || (case when r ~ '^[3-9]\.\d$' then 'PASS  distance is calculated (' || r || ' km)' else 'FAIL  distance <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_min_price := 100000) where id = %L$q$, biz));
  res := res || (case when r = '0' then 'PASS  price filter excludes a more expensive minimum' else 'FAIL  price filter <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_max_price := 100000) where id = %L$q$, biz));
  res := res || (case when r = '1' then 'PASS  price filter includes a matching business' else 'FAIL  price include <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_min_rating := 4) where id = %L$q$, biz));
  res := res || (case when r = '0' then 'PASS  rating filter hides unrated businesses (no fake ratings)' else 'FAIL  rating filter <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select open_now::text from public.nearby_businesses(p_open_now := true) where id = %L$q$, biz));
  res := res || (case when r = 'true' then 'PASS  open-now filter uses business hours (Manila time)' else 'FAIL  open now <-- ' || r end);
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses(p_available_days := 1) where id = %L$q$, biz));
  res := res || (case when r ~ '^\d+$' then 'PASS  availability filter runs for signed-in users' else 'FAIL  availability filter <-- ' || r end);

  -- suspended / unpublished businesses never appear
  update public.businesses set is_published = false where id = biz;
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.nearby_businesses() where id = %L$q$, biz));
  res := res || (case when r = '0' then 'PASS  unpublished businesses never appear' else 'FAIL  unpublished listed <-- ' || r end);

  n := (select count(*) from unnest(res) as tt(v) where tt.v like 'FAIL%');
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), n, array_to_string(res, E'\n');
end $t$;
