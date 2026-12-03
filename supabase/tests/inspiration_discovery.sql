-- Rolled-back test for Inspiration discovery. Paste into the SQL editor; expect "ERROR: RESULTS (N checks, 0 failures)".
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  if p_uid is null then perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true); execute 'set local role anon';
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
  begin execute p_sql into v; v := coalesce(v, 'ok');
  exception when others then reset role; perform set_config('request.jwt.claims','',true); return 'ERR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims','',true); return v;
end $f$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000f0'; X uuid := '00000000-0000-4000-8000-0000000000f1';
  b1 uuid; b2 uuid; svc uuid; svc2 uuid; cat uuid; r text; res text[] := '{}'; fails int := 0; s text;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-insp-live','Live Lash Studio', true, O) returning id into b1;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-insp-hidden','Hidden Studio', false, O) returning id into b2;
  insert into public.business_members (business_id, user_id, role) values (b1, O, 'owner');
  insert into public.services (business_id, name, price_minor, duration_minutes) values (b1,'Wispy Set',150000,120) returning id into svc;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (b2,'Other',1000,30) returning id into svc2;
  select id into cat from public.inspiration_categories where business_id is null and slug = 'lashes-wispy-lashes';
  insert into public.inspiration_media (business_id, image_url, title, tags, platform_category_id, linked_service_id, status, rights_confirmed_at) values (b1,'https://x/pub.jpg','Soft wispy set','{natural,wispy}',cat,svc,'published', now());
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b1,'https://x/draft.jpg','Draft secret','draft', cat, now());
  insert into public.inspiration_media (business_id, image_url, title, status) values (b1,'https://x/pend.jpg','Pending secret','pending_review');
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b2,'https://x/hid.jpg','Hidden business post','published', cat, now());

  -- anon: only the published post of the published business
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  s := case when r = '1' then 'PASS  anon sees only the published post of a published business' else 'FAIL  anon browse count '||r end; res := res || s;
  r := pg_temp.run_as(X, $q$select count(*)::text from public.inspiration_media where title like '%secret%'$q$);
  s := case when r = '0' then 'PASS  customer cannot read drafts/pending posts directly' else 'FAIL  drafts leaked '||r end; res := res || s;
  r := pg_temp.run_as(O, $q$select count(*)::text from public.inspiration_media where title like '%secret%'$q$);
  s := case when r = '2' then 'PASS  owner sees own drafts' else 'FAIL  owner drafts '||r end; res := res || s;
  r := pg_temp.run_as(O, $q$select count(*)::text from public.browse_inspiration()$q$);
  s := case when r = '1' then 'PASS  discovery excludes drafts even for owner' else 'FAIL  owner browse '||r end; res := res || s;
  -- search
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration('natural wispy lashes')$q$);
  s := case when r = '1' then 'PASS  multi-word search matches title/tags/category' else 'FAIL  search '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration('chrome')$q$);
  s := case when r = '0' then 'PASS  non-matching search returns nothing' else 'FAIL  nomatch '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration(null,'lashes')$q$);
  s := case when r = '1' then 'PASS  parent category filter includes children' else 'FAIL  parent cat '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration(null,'nails')$q$);
  s := case when r = '0' then 'PASS  other category excludes it' else 'FAIL  other cat '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select service_price_minor::text from public.browse_inspiration('wispy')$q$);
  s := case when r = '150000' then 'PASS  price comes from the linked service' else 'FAIL  price '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration('%')$q$);
  s := case when r = '0' then 'PASS  LIKE wildcards in the query are escaped' else 'FAIL  wildcard '||r end; res := res || s;
  -- integrity
  begin update public.inspiration_media set linked_service_id = svc2 where title = 'Soft wispy set'; res := res || 'FAIL  cross-business service link allowed'::text;
  exception when others then res := res || 'PASS  cannot link another business''s service'::text; end;
  -- legacy flag stays in sync
  update public.inspiration_media set is_published = true where title = 'Draft secret';
  r := (select status from public.inspiration_media where title = 'Draft secret');
  s := case when r = 'published' then 'PASS  legacy is_published=true publishes' else 'FAIL  legacy sync '||r end; res := res || s;
  -- platform categories are not editable by business owners
  r := pg_temp.run_as(O, $q$with u as (update public.inspiration_categories set name = 'Hacked' where business_id is null returning 1) select count(*)::text from u$q$);
  s := case when r = '0' then 'PASS  owner cannot edit platform categories' else 'FAIL  platform edit '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.inspiration_categories where business_id is null$q$);
  s := case when r::int >= 48 then 'PASS  anon can read the platform taxonomy' else 'FAIL  taxonomy '||r end; res := res || s;

  select count(*) into fails from unnest(res) as e(line) where e.line like 'FAIL%';
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), fails, array_to_string(res, E'\n');
end $t$;
