-- Rolled-back test for business portfolio management. Expect "ERROR: RESULTS (N checks, 0 failures)".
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
  O uuid := '00000000-0000-4000-8000-0000000000b1'; ST uuid := '00000000-0000-4000-8000-0000000000b2'; O2 uuid := '00000000-0000-4000-8000-0000000000b3'; C uuid := '00000000-0000-4000-8000-0000000000b4';
  b1 uuid; b2 uuid; cat uuid; post uuid; bd uuid; r text; res text[] := '{}'; fails int := 0; s text;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(ST,'s@hygieia-test.invalid','authenticated','authenticated'),
    (O2,'o2@hygieia-test.invalid','authenticated','authenticated'),(C,'c@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-pm1','Portfolio One', true, O) returning id into b1;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-pm2','Portfolio Two', true, O2) returning id into b2;
  insert into public.business_members (business_id, user_id, role) values (b1, O, 'owner'), (b1, ST, 'staff'), (b2, O2, 'owner');
  select id into cat from public.inspiration_categories where business_id is null and slug = 'nails-french-tips';
  insert into public.inspiration_media (business_id, image_url, status) values (b1, 'https://x/a.jpg', 'draft') returning id into post;

  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set status='published' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r ~ 'Add a title' then 'PASS  cannot publish without a title' else 'FAIL  no-title '||r end; res := res || s;
  update public.inspiration_media set title = 'French set' where id = post;
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set status='published' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r ~ 'Choose a category' then 'PASS  cannot publish without a category' else 'FAIL  no-cat '||r end; res := res || s;
  update public.inspiration_media set platform_category_id = cat where id = post;
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set status='published' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r ~ 'Confirm you have the rights' then 'PASS  cannot publish without rights confirmation' else 'FAIL  no-rights '||r end; res := res || s;
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set rights_confirmed_at='2000-01-01', status='published' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r = '1' then 'PASS  owner publishes with title, category and rights' else 'FAIL  publish '||r end; res := res || s;
  r := (select (rights_confirmed_at > now() - interval '1 minute' and rights_confirmed_by = O)::text from public.inspiration_media where id = post);
  s := case when r = 'true' then 'PASS  rights stamp is set by the database (time and user), not the client' else 'FAIL  stamp '||r end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  s := case when r = '1' then 'PASS  published post is visible to the public' else 'FAIL  public '||r end; res := res || s;

  -- permissions
  r := pg_temp.run_as(ST, format($q$with u as (update public.inspiration_media set title='hijack' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r = '0' then 'PASS  staff cannot edit posts they do not own' else 'FAIL  staff edit '||r end; res := res || s;
  r := pg_temp.run_as(ST, format($q$insert into public.inspiration_media (business_id, image_url) values (%L,'https://x/s.jpg') returning id::text$q$, b1));
  s := case when r ~ '^ERR' then 'PASS  staff cannot create posts that are not their own' else 'FAIL  staff create' end; res := res || s;
  r := pg_temp.run_as(O2, format($q$with u as (update public.inspiration_media set title='hijack' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r = '0' then 'PASS  another business owner cannot edit this post' else 'FAIL  cross edit '||r end; res := res || s;
  r := pg_temp.run_as(O2, format($q$insert into public.inspiration_media (business_id, image_url) values (%L,'https://x/h.jpg') returning id::text$q$, b1));
  s := case when r ~ '^ERR' then 'PASS  another business owner cannot add posts to this business' else 'FAIL  cross create' end; res := res || s;

  -- links
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set staff_user_id=%L where id=%L returning 1) select count(*)::text from u$q$, C, post));
  s := case when r ~ 'artist must be a member' then 'PASS  artist must belong to the business' else 'FAIL  artist '||r end; res := res || s;
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set staff_user_id=%L where id=%L returning 1) select count(*)::text from u$q$, ST, post));
  s := case when r = '1' then 'PASS  a business member can be set as the artist' else 'FAIL  member artist '||r end; res := res || s;

  -- stats
  insert into public.inspiration_media (business_id, image_url, status) values (b1,'https://x/d.jpg','draft'),(b1,'https://x/p2.jpg','pending_review');
  insert into public.inspiration_boards (user_id, title) values (C, 'c') returning id into bd;
  insert into public.inspiration_board_items (board_id, post_id) values (bd, post);
  r := pg_temp.run_as(O, format($q$select (published||'/'||drafts||'/'||pending||'/'||saves||'/'||saving_customers) from public.portfolio_stats(%L)$q$, b1));
  s := case when r = '1/1/1/1/1' then 'PASS  stats are real counts (published/drafts/pending/saves/customers)' else 'FAIL  stats '||r end; res := res || s;
  r := pg_temp.run_as(C, format($q$select published::text from public.portfolio_stats(%L)$q$, b1));
  s := case when r ~ 'forbidden' then 'PASS  customers cannot read portfolio stats' else 'FAIL  customer stats '||r end; res := res || s;
  r := pg_temp.run_as(ST, format($q$select published::text from public.portfolio_stats(%L)$q$, b1));
  s := case when r ~ 'forbidden' then 'PASS  staff without permission cannot read portfolio stats' else 'FAIL  staff stats '||r end; res := res || s;
  r := pg_temp.run_as(O2, format($q$select published::text from public.portfolio_stats(%L)$q$, b1));
  s := case when r ~ 'forbidden' then 'PASS  other business owner cannot read these stats' else 'FAIL  cross stats '||r end; res := res || s;
  r := pg_temp.run_as(O, format($q$select saves::text from public.portfolio_top_saved(%L)$q$, b1));
  s := case when r = '1' then 'PASS  top saved posts reflect real saves' else 'FAIL  top saved '||r end; res := res || s;

  -- unpublish / archive / republish
  update public.inspiration_media set status = 'archived' where id = post;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  s := case when r = '0' then 'PASS  archived posts disappear from discovery' else 'FAIL  archived visible '||r end; res := res || s;
  r := pg_temp.run_as(O, format($q$with u as (update public.inspiration_media set status='published' where id=%L returning 1) select count(*)::text from u$q$, post));
  s := case when r = '1' then 'PASS  republishing keeps the original rights confirmation' else 'FAIL  republish '||r end; res := res || s;
  -- customer boards survive removal of a post from public view
  update public.inspiration_media set status = 'draft' where id = post;
  r := pg_temp.run_as(C, format($q$select count(*)::text from public.get_board_items(%L)$q$, bd));
  s := case when r = '1' then 'PASS  saved item remains on the customer board when unpublished' else 'FAIL  board item '||r end; res := res || s;

  select count(*) into fails from unnest(res) as e(line) where e.line like 'FAIL%';
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), fails, array_to_string(res, E'\n');
end $t$;
