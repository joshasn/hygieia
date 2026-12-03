-- Rolled-back test for boards, saves and private references. Expect "ERROR: RESULTS (N checks, 0 failures)".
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
  A uuid := '00000000-0000-4000-8000-0000000000a1'; B uuid := '00000000-0000-4000-8000-0000000000a2'; OW uuid := '00000000-0000-4000-8000-0000000000a3';
  biz uuid; pub uuid; drf uuid; bd uuid; refa uuid; tok uuid; r text; res text[] := '{}'; fails int := 0; s text; i int;
begin
  insert into auth.users (id, email, aud, role) values (A,'a@hygieia-test.invalid','authenticated','authenticated'),(B,'b@hygieia-test.invalid','authenticated','authenticated'),(OW,'ow@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-board','Board Test Studio', true, OW) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, OW, 'owner');
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz,'https://x/p.jpg','Pub','published', (select id from public.inspiration_categories where business_id is null and slug = 'nails-french-tips'), now()) returning id into pub;
  insert into public.inspiration_media (business_id, image_url, title, status) values (biz,'https://x/d.jpg','Drf','draft') returning id into drf;

  r := pg_temp.run_as(A, format($q$select public.save_post_to_board(%L)::text$q$, pub));
  s := case when r !~ '^ERR' then 'PASS  customer can save a published post (default board created)' else 'FAIL  save '||r end; res := res || s;
  select id into bd from public.inspiration_boards where user_id = A and is_default;
  r := pg_temp.run_as(A, format($q$select public.save_post_to_board(%L)::text$q$, pub));
  r := pg_temp.run_as(A, format($q$select count(*)::text from public.get_board_items(%L)$q$, bd));
  s := case when r = '1' then 'PASS  saving twice is idempotent' else 'FAIL  dup '||r end; res := res || s;
  r := pg_temp.run_as(A, format($q$select public.save_post_to_board(%L)::text$q$, drf));
  s := case when r ~ '^ERR' then 'PASS  cannot save a draft post' else 'FAIL  draft saved' end; res := res || s;
  r := pg_temp.run_as(null, format($q$select public.save_post_to_board(%L)::text$q$, pub));
  s := case when r ~ '^ERR' then 'PASS  anonymous cannot save' else 'FAIL  anon save' end; res := res || s;

  -- isolation
  r := pg_temp.run_as(B, $q$select count(*)::text from public.inspiration_boards$q$);
  s := case when r = '0' then 'PASS  customer B cannot see customer A boards' else 'FAIL  boards leaked '||r end; res := res || s;
  r := pg_temp.run_as(B, $q$select count(*)::text from public.inspiration_board_items$q$);
  s := case when r = '0' then 'PASS  customer B cannot see customer A saved items' else 'FAIL  items leaked '||r end; res := res || s;
  r := pg_temp.run_as(B, format($q$select public.save_post_to_board(%L, %L)::text$q$, pub, bd));
  s := case when r ~ '^ERR' then 'PASS  customer B cannot add to customer A board' else 'FAIL  foreign board write' end; res := res || s;
  r := pg_temp.run_as(B, format($q$with u as (update public.inspiration_boards set title='x' where id=%L returning 1) select count(*)::text from u$q$, bd));
  s := case when r = '0' then 'PASS  customer B cannot rename customer A board' else 'FAIL  foreign rename '||r end; res := res || s;
  r := pg_temp.run_as(B, format($q$select public.set_board_visibility(%L,'link')::text$q$, bd));
  s := case when r ~ '^ERR' then 'PASS  customer B cannot share customer A board' else 'FAIL  foreign share' end; res := res || s;

  -- private references
  r := pg_temp.run_as(A, format($q$insert into public.customer_references (storage_path, content_type, size_bytes) values ('%s/r1.jpg','image/jpeg',1000) returning id::text$q$, A));
  s := case when r !~ '^ERR' then 'PASS  customer can create a private reference' else 'FAIL  ref '||r end; res := res || s;
  select id into refa from public.customer_references where user_id = A limit 1;
  r := pg_temp.run_as(A, format($q$insert into public.customer_references (storage_path, content_type, size_bytes) values ('%s/r2.jpg','image/jpeg',1000) returning id::text$q$, B));
  s := case when r ~ '^ERR' then 'PASS  cannot register a reference under another user''s folder' else 'FAIL  folder spoof' end; res := res || s;
  r := pg_temp.run_as(A, $q$insert into public.customer_references (storage_path, content_type, size_bytes) values (auth.uid()::text||'/big.jpg','image/jpeg',9999999) returning id::text$q$);
  s := case when r ~ '^ERR' then 'PASS  oversize reference rejected' else 'FAIL  oversize accepted' end; res := res || s;
  r := pg_temp.run_as(A, $q$insert into public.customer_references (storage_path, content_type, size_bytes) values (auth.uid()::text||'/x.gif','image/gif',100) returning id::text$q$);
  s := case when r ~ '^ERR' then 'PASS  non-image type rejected' else 'FAIL  gif accepted' end; res := res || s;
  r := pg_temp.run_as(B, $q$select count(*)::text from public.customer_references$q$);
  s := case when r = '0' then 'PASS  customer B cannot see customer A references' else 'FAIL  refs leaked '||r end; res := res || s;
  insert into public.inspiration_boards (user_id, title) values (B, 'B board') returning id into tok;
  r := pg_temp.run_as(B, format($q$insert into public.inspiration_board_items (board_id, reference_id) values (%L, %L) returning id::text$q$, tok, refa));
  s := case when r ~ '^ERR' then 'PASS  customer B cannot attach customer A reference' else 'FAIL  foreign reference attach' end; res := res || s;
  -- upload rate limit
  for i in 1..30 loop begin
    insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (A, A::text||'/rl'||i||'.jpg','image/png',10);
  exception when others then null; end; end loop;
  r := pg_temp.run_as(A, $q$insert into public.customer_references (storage_path, content_type, size_bytes) values (auth.uid()::text||'/rlx.jpg','image/png',10) returning id::text$q$);
  s := case when r ~ 'Too many uploads' then 'PASS  upload rate limit (30/hour) enforced' else 'FAIL  rate limit '||r end; res := res || s;

  -- sharing
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.get_shared_board(%L)$q$, (select share_token from public.inspiration_boards where id = bd)));
  s := case when r = '0' then 'PASS  private board is not readable by its token' else 'FAIL  private shared '||r end; res := res || s;
  r := pg_temp.run_as(A, format($q$select public.set_board_visibility(%L,'link')::text$q$, bd));
  tok := r::uuid;
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.get_shared_board(%L)$q$, tok));
  s := case when r = '1' then 'PASS  link-shared board readable anonymously via token' else 'FAIL  shared '||r end; res := res || s;
  insert into public.inspiration_board_items (board_id, reference_id, position) values (bd, refa, 5);
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.get_shared_board(%L)$q$, tok));
  s := case when r = '1' then 'PASS  private references never appear in a shared board' else 'FAIL  ref in share '||r end; res := res || s;
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.get_shared_board(%L)$q$, gen_random_uuid()));
  s := case when r = '0' then 'PASS  unknown token returns nothing' else 'FAIL  token guess '||r end; res := res || s;
  r := pg_temp.run_as(A, format($q$select public.set_board_visibility(%L,'private')::text$q$, bd));
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.get_shared_board(%L)$q$, tok));
  s := case when r = '0' then 'PASS  making a board private revokes the link' else 'FAIL  revoke '||r end; res := res || s;
  r := pg_temp.run_as(A, format($q$select public.set_board_visibility(%L,'link')::text$q$, bd));
  s := case when r::uuid <> tok then 'PASS  re-sharing issues a new token' else 'FAIL  token reused' end; res := res || s;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.inspiration_boards$q$);
  s := case when r = '0' then 'PASS  anon cannot list boards' else 'FAIL  anon boards '||r end; res := res || s;

  -- unpublishing hides the post from board contents
  update public.inspiration_media set status = 'archived' where id = pub;
  r := pg_temp.run_as(A, format($q$select (not available)::text||coalesce(image_url,'-') from public.get_board_items(%L) where post_id is not null$q$, bd));
  s := case when r = 'true-' then 'PASS  unpublished post shows as unavailable with no image' else 'FAIL  unpublish '||r end; res := res || s;

  select count(*) into fails from unnest(res) as e(line) where e.line like 'FAIL%';
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), fails, array_to_string(res, E'\n');
end $t$;
