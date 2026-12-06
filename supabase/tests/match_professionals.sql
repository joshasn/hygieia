-- Rolled-back test for match_professionals (migration 20261129000001). Expect "ERROR: RESULTS (N checks, 0 failures)".
create or replace function pg_temp.line(p_name text, p_ok boolean, p_detail text default '') returns text language sql as
$$ select case when coalesce(p_ok, false) then 'PASS  ' else 'FAIL  ' end || p_name || case when coalesce(p_ok, false) then '' else '   <-- ' || coalesce(p_detail, 'null') end $$;

do $test$
declare
  O uuid := '00000000-0000-4000-8000-0000000000d0';
  nails uuid := (select id from public.business_categories where slug='nails');
  hair uuid := (select id from public.business_categories where slug='hair');
  top uuid := (select id from public.inspiration_categories where slug='nails' and business_id is null);
  A uuid; A2 uuid; B uuid; C uuid; D uuid; srcpost uuid; n int; r record; ids uuid[]; res text[] := '{}'; cnt int;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-m-a','Match A', true, O) returning id into A;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-m-a2','Match A2', true, O) returning id into A2;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-m-b','Match B paused', true, O) returning id into B;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-m-c','Match C hair only', true, O) returning id into C;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-m-d','Match D unpublished', false, O) returning id into D;
  insert into public.business_category_links (business_id, category_id) values (A,nails),(A2,nails),(B,nails),(C,hair),(D,nails);
  insert into public.services (business_id, name, price_minor, duration_minutes, category_id) values
    (A,'Gel Set',50000,60,nails),(A,'Chrome Set',80000,90,nails),(A,'Old inactive',10000,30,nails),(A,'Haircut',30000,30,hair),
    (B,'Gel Set B',40000,60,nails),(C,'Haircut C',30000,30,hair),(D,'Gel Set D',40000,60,nails);
  update public.services set is_active = false where name = 'Old inactive';
  insert into public.services (business_id, name, price_minor, duration_minutes, category_id) values (A2,'Uncategorised manicure',45000,45,null);
  insert into public.booking_settings (business_id, bookings_paused) values (B, true) on conflict (business_id) do update set bookings_paused = true;

  insert into public.inspiration_media (business_id, image_url, title, tags, platform_category_id, status, rights_confirmed_at) values (A,'https://x/a-chrome.jpg','Chrome almond','{chrome,almond}',top,'published', now()) returning id into srcpost;
  insert into public.inspiration_media (business_id, image_url, title, tags, platform_category_id, status, rights_confirmed_at) values (A,'https://x/a-plain.jpg','Plain set','{}',top,'published', now());
  insert into public.inspiration_media (business_id, image_url, title, platform_category_id, status, rights_confirmed_at) values (A2,'https://x/a2-draft.jpg','Draft secret',top,'draft', now());

  -- 1. by category: qualifying businesses only
  select array_agg(m.business_id) into ids from public.match_professionals(null, 'nails', '{}') m;
  res := res || pg_temp.line('category match returns the businesses that offer nail services', A = any(ids) and A2 = any(ids), ids::text);
  res := res || pg_temp.line('paused, hair-only and unpublished businesses are excluded', not (B = any(ids)) and not (C = any(ids)) and not (D = any(ids)), ids::text);
  res := res || pg_temp.line('an uncategorised service still counts for a business listed in the category', A2 = any(ids));

  -- 2. style keywords rank the business with matching work first and explain why
  select * into r from public.match_professionals(null, 'nails', array['chrome']) order by score desc limit 1;
  res := res || pg_temp.line('matching style ranks first', r.business_id = A, r.business_id::text);
  res := res || pg_temp.line('reasons name the real signals', r.reasons @> array['similar_style','relevant_portfolio','offers_service','matching_category'], r.reasons::text);
  res := res || pg_temp.line('no visual-similarity claim without embeddings', not ('similar_look' = any(r.reasons)), r.reasons::text);
  select * into r from public.match_professionals(null, 'nails', array['chrome']) where business_id = A2;
  res := res || pg_temp.line('business without portfolio gets no portfolio reasons', not ('relevant_portfolio' = any(r.reasons)) and not ('similar_style' = any(r.reasons)), r.reasons::text);

  -- 3. services and prices are the real ones
  select * into r from public.match_professionals(null, 'nails', '{}') where business_id = A;
  res := res || pg_temp.line('only active, relevant services are listed', jsonb_array_length(r.services) = 2 and r.services::text not like '%Haircut%' and r.services::text not like '%inactive%', r.services::text);
  res := res || pg_temp.line('starting price is the cheapest relevant service', r.price_from_minor = 50000, r.price_from_minor::text);
  res := res || pg_temp.line('rating is zero when there are no reviews (never invented)', r.avg_rating = 0 and r.review_count = 0, r.avg_rating::text);

  -- 4. portfolio is published work only
  select * into r from public.match_professionals(null, 'nails', '{}') where business_id = A2;
  res := res || pg_temp.line('drafts never appear in matching portfolios', jsonb_array_length(r.portfolio) = 0 and r.portfolio::text not like '%secret%', r.portfolio::text);
  select * into r from public.match_professionals(null, 'nails', array['chrome']) where business_id = A;
  res := res || pg_temp.line('styled work is shown first', r.portfolio->0->>'title' = 'Chrome almond', r.portfolio::text);

  -- 5. matching from a post
  select array_agg(m.business_id) into ids from public.match_professionals(srcpost) m;
  res := res || pg_temp.line('matching from a post finds professionals in its category', A2 = any(ids), ids::text);
  select count(*) into cnt from public.match_professionals(gen_random_uuid());
  res := res || pg_temp.line('unknown or unpublished post returns nothing', cnt = 0, cnt::text);
  update public.inspiration_media set status = 'draft' where id = srcpost;
  select count(*) into cnt from public.match_professionals(srcpost);
  res := res || pg_temp.line('an unpublished post cannot be used as a source', cnt = 0, cnt::text);

  -- 6. no-match cases
  select count(*) into cnt from public.match_professionals(null, 'zzz-unknown', '{}');
  res := res || pg_temp.line('unknown category returns nothing', cnt = 0, cnt::text);
  select count(*) into cnt from public.match_professionals(null, 'tattoos', '{}');
  res := res || pg_temp.line('category nobody offers returns nothing (no guessing)', cnt = 0, cnt::text);
  select count(*) into cnt from public.match_professionals(null, null, '{}');
  res := res || pg_temp.line('no category and no post returns nothing', cnt = 0, cnt::text);

  -- 7. paging and guests
  select count(*) into cnt from public.match_professionals(null, 'nails', '{}', null, null, null, 1, 0);
  res := res || pg_temp.line('limit is honoured', cnt = 1, cnt::text);
  select count(*) into cnt from public.match_professionals(null, 'nails', '{}', null, null, null, 1, 5);
  res := res || pg_temp.line('offset past the end is empty', cnt = 0, cnt::text);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) into cnt from public.match_professionals(null, 'nails', '{}');
  reset role;
  res := res || pg_temp.line('guests can browse matches', cnt >= 2, cnt::text);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
