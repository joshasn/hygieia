-- Rolled-back test for "Find this look near me". Paste into the SQL editor; expect "ERROR: RESULTS (N checks, 0 failures)".
-- Run AFTER applying migration 20261128000007. Vectors are synthetic (rolled back); only filtering, ranking and privacy are tested here.
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  if p_uid is null then perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true); execute 'set local role anon';
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
  begin execute p_sql into v; v := coalesce(v, 'ok');
  exception when others then reset role; perform set_config('request.jwt.claims','',true); return 'ERR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims','',true); return v;
end $f$;
create or replace function pg_temp.v(a float, b float) returns extensions.vector language sql as $$
  select ('[' || a || ',' || b || repeat(',0', 510) || ']')::extensions.vector $$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000f0'; X uuid := '00000000-0000-4000-8000-0000000000f1';
  cat uuid; cat2 uuid; bn uuid; bm uuid; bf uuid; bh uuid; ba uuid; bx uuid; bu uuid;
  r text; res text[] := '{}'; s_ text;
  -- customer in Makati
  LAT constant float := 14.5547; LNG constant float := 121.0244;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  select id into cat from public.inspiration_categories where business_id is null and slug = 'nails-gel-nails';
  select id into cat2 from public.inspiration_categories where business_id is null and slug = 'lashes-wispy-lashes';

  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-near','Near Studio', true, O, 14.5560, 121.0250, 'exact') returning id into bn;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-mid','Mid Studio', true, O, 14.5176, 121.0509, 'exact') returning id into bm;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-far','Far Studio', true, O, 10.3157, 123.8854, 'exact') returning id into bf;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-hid','Hidden Studio', true, O, 14.5548, 121.0245, 'hidden') returning id into bh;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-after','After Booking Studio', true, O, 14.5549, 121.0246, 'after_booking') returning id into ba;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-apx','Approx Studio', true, O, 14.5555, 121.0255, 'approximate') returning id into bx;
  insert into public.businesses (slug, name, is_published, created_by, latitude, longitude, location_visibility) values ('t-nm-unpub','Unpublished Studio', false, O, 14.5550, 121.0250, 'exact') returning id into bu;

  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values
    (bn,'https://x/n.jpg','Near post','published',cat,now()), (bm,'https://x/m.jpg','Mid post','published',cat,now()), (bf,'https://x/f.jpg','Far post','published',cat,now()),
    (bh,'https://x/h.jpg','Hidden post','published',cat,now()), (ba,'https://x/a.jpg','After post','published',cat,now()), (bx,'https://x/x.jpg','Approx post','published',cat2,now()),
    (bu,'https://x/u.jpg','Unpub business post','published',cat,now()), (bn,'https://x/d.jpg','Near draft','draft',cat,now());
  -- similarity to the query vector (1,0): Far is the best match overall, then Hidden/After/Unpub/draft, then Near, Approx, Mid
  update public.inspiration_embeddings e set embedding = pg_temp.v(x.a, x.b), status = 'ready', image_sha256 = e.media_id::text, locked_at = null
    from (values ('Far post',1.0,0.0),('Hidden post',0.99,0.141),('After post',0.98,0.199),('Unpub business post',0.97,0.243),('Near draft',0.96,0.28),
                 ('Near post',0.8,0.6),('Approx post',0.7,0.714),('Mid post',0.6,0.8)) as x(t,a,b)
    join public.inspiration_media m on m.title = x.t where e.media_id = m.id;

  -- radius filter + ranking
  r := (select string_agg(t, ',') from (select title t from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10) order by similarity desc) z);
  s_ := case when r = 'Near post,Approx post,Mid post' then 'PASS  within 10 km: nearby work only, ranked by look (Near, Approx, Mid)' else 'FAIL  radius 10 -> '||coalesce(r,'null') end; res := res || s_;
  r := (select string_agg(t, ',') from (select title t from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 3) order by similarity desc) z);
  s_ := case when r = 'Near post,Approx post' then 'PASS  a 3 km radius drops the studio about 5 km away' else 'FAIL  radius 3 -> '||coalesce(r,'null') end; res := res || s_;
  r := (select title from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10, null, null, null, 1));
  s_ := case when r = 'Near post' then 'PASS  radius is applied before ranking and the limit (best overall match is far away, so it is not returned)' else 'FAIL  limit 1 -> '||coalesce(r,'null') end; res := res || s_;
  r := (select string_agg(t, ',') from (select title t from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 1000) order by similarity desc) z);
  s_ := case when r not like '%Far post%' then 'PASS  radius is capped at 50 km' else 'FAIL  radius cap '||r end; res := res || s_;
  r := (select string_agg(t, ',') from (select title t from public.search_inspiration_near(pg_temp.v(1,0), 10.32, 123.89, 5) order by similarity desc) z);
  s_ := case when r = 'Far post' then 'PASS  works in other cities (Cebu finds the Cebu studio)' else 'FAIL  cebu '||coalesce(r,'null') end; res := res || s_;

  -- privacy and visibility
  r := (select string_agg(t, ',') from (select title t from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10)) z);
  s_ := case when r not like '%Hidden post%' and r not like '%After post%' then 'PASS  businesses with a hidden or after-booking location never appear near me' else 'FAIL  hidden shown '||r end; res := res || s_;
  s_ := case when r not like '%Unpub%' and r not like '%draft%' then 'PASS  unpublished businesses and draft posts are excluded' else 'FAIL  unpub/draft '||r end; res := res || s_;
  r := (select string_agg(n, ',') from (select unnest(proargnames) n, unnest(proargmodes) m from pg_proc where proname = 'search_inspiration_near' and pronamespace = 'public'::regnamespace) z where m = 't');
  s_ := case when r !~* '(latitude|longitude|street|lat,|lng|address|pin)' then 'PASS  result has no business coordinates or street address' else 'FAIL  leaked column in '||r end; res := res || s_;
  r := (select string_agg(distinct (distance_km = ceil(distance_km))::text, ',') from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10));
  s_ := case when r = 'true' then 'PASS  distance is a whole number of kilometres (coarse)' else 'FAIL  distance '||coalesce(r,'null') end; res := res || s_;
  r := (select distance_km::text from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10) where title = 'Mid post');
  s_ := case when r::float between 4 and 7 then 'PASS  distance is about right (Makati to BGC is 4-7 km)' else 'FAIL  mid distance '||coalesce(r,'null') end; res := res || s_;
  r := (select string_agg(title || ':' || distance_km, ',' order by title) from public.search_inspiration_near(pg_temp.v(1,0), 14.5504, 121.0204, 10));
  s_ := case when r = (select string_agg(title || ':' || distance_km, ',' order by title) from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10))
             then 'PASS  positions within the same ~1 km cell give identical results (the database rounds the customer position)' else 'FAIL  rounding '||coalesce(r,'null') end; res := res || s_;
  s_ := case when (select provolatile from pg_proc where proname = 'search_inspiration_near' and pronamespace = 'public'::regnamespace) = 's' then 'PASS  function is STABLE: it cannot write the customer position anywhere' else 'FAIL  function is not stable' end; res := res || s_;

  -- bad input / filters / permissions
  r := (select count(*)::text from public.search_inspiration_near(pg_temp.v(1,0), 200, LNG, 10));
  s_ := case when r = '0' then 'PASS  an invalid latitude returns nothing' else 'FAIL  bad lat '||r end; res := res || s_;
  r := (select count(*)::text from public.search_inspiration_near(null, LAT, LNG, 10));
  s_ := case when r = '0' then 'PASS  a missing embedding returns nothing' else 'FAIL  null embedding '||r end; res := res || s_;
  r := (select string_agg(title, ',') from public.search_inspiration_near(pg_temp.v(1,0), LAT, LNG, 10, 'lashes-wispy-lashes'));
  s_ := case when r = 'Approx post' then 'PASS  category filter works together with distance' else 'FAIL  category '||coalesce(r,'null') end; res := res || s_;
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.search_inspiration_near(pg_temp.v(1,0), %s, %s, 10)$q$, LAT, LNG));
  s_ := case when r = '3' then 'PASS  signed-out visitors get the same public results' else 'FAIL  anon '||r end; res := res || s_;
  r := pg_temp.run_as(X, format($q$select count(*)::text from public.search_inspiration_near(pg_temp.v(1,0), %s, %s, 10)$q$, LAT, LNG));
  s_ := case when r = '3' then 'PASS  a signed-in customer gets the same public results' else 'FAIL  customer '||r end; res := res || s_;

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $t$;
