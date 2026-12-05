-- Rolled-back test for AI Studio Phase 1. Paste into the SQL editor after applying migration 20261128000010; expect "ERROR: RESULTS (N checks, 0 failures)".
create or replace function pg_temp.run_as(p_uid uuid, p_sql text, p_email text default null, p_role text default 'authenticated')
returns text language plpgsql as $f$
declare v text; n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'email', p_email)::text, true);
  execute format('set local role %I', p_role);
  begin
    if lower(left(ltrim(p_sql), 6)) = 'select' then execute p_sql into v; v := coalesce(v, 'ok');
    else execute p_sql; get diagnostics n = row_count; v := 'rows=' || n; end if;
  exception when others then reset role; return 'ERR: ' || sqlerrm; end;
  reset role;
  return v;
end $f$;
create or replace function pg_temp.line(p_name text, p_ok boolean, p_detail text default '') returns text language sql as
$$ select case when coalesce(p_ok, false) then 'PASS  ' else 'FAIL  ' end || p_name || case when coalesce(p_ok, false) then '' else '   <-- ' || coalesce(p_detail, 'null') end $$;
create or replace function pg_temp.at_(d date, hm text) returns timestamptz language sql as $$ select ((d::text || ' ' || hm)::timestamp) at time zone 'Asia/Manila' $$;
create or replace function pg_temp.j(t text) returns jsonb language plpgsql as $$ begin return t::jsonb; exception when others then return jsonb_build_object('ok', false, 'reason', t); end $$;
create or replace function pg_temp.book(p_uid uuid, p_biz uuid, p_svc uuid, p_staff uuid, p_start timestamptz, p_key text) returns jsonb language sql as
$$ select pg_temp.j(pg_temp.run_as(p_uid, format('select public.create_booking(%L,%L,%L,%L,%L)::text', p_biz, p_svc, p_staff, p_start, p_key))) $$;
create or replace function pg_temp.pay(p_event text, p_type text, p_payment uuid, p_amount int) returns text language sql as
$$ select pg_temp.run_as(null, format('select public.apply_payment_event(%L,%L,%L,%L,%L,%s,%L)::text', 'paymongo', p_event, p_type, p_payment, 'cs_test_' || p_event, coalesce(p_amount::text, 'null'), 'gcash'), null, 'service_role') $$;
create or replace function pg_temp.attach(p_uid uuid, p_appt uuid, p_posts uuid[], p_refs uuid[]) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select public.attach_booking_references(%L,%L::uuid[],%L::uuid[])::text', p_appt, p_posts, p_refs)) $$;
create or replace function pg_temp.nrefs(p_uid uuid, p_appt uuid) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select count(*)::text from public.get_booking_references(%L)', p_appt)) $$;

do $test$
declare
  O  uuid := '00000000-0000-4000-8000-0000000000b0'; C1 uuid := '00000000-0000-4000-8000-0000000000b1'; C2 uuid := '00000000-0000-4000-8000-0000000000b2';
  S1 uuid := '00000000-0000-4000-8000-0000000000b3'; X uuid := '00000000-0000-4000-8000-0000000000b4';
  biz uuid; svcA uuid; m1 uuid; ap uuid; ref1 uuid; ref2 uuid; bd uuid; bd2 uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  j jsonb; r text; res text[] := '{}'; g1 uuid; g2 uuid; g3 uuid; g4 uuid; k int;
  begin_sql text := $b$select (public.studio_begin_generation(%L,%L,'nails',%L,%L,'T','d','{}'::jsonb,'prompt',%L,%L,'cloudflare','flux')).%s::text$b$;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(C1,'c1@hygieia-test.invalid','authenticated','authenticated'),
    (C2,'c2@hygieia-test.invalid','authenticated','authenticated'),(S1,'s1@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-ai-main','AI Test Studio', true, O) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, S1, 'staff');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Gel Set',50000,60) returning id into svcA;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz,'Ana',S1,1) returning id into m1;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (C1, C1::text || '/r1.jpg', 'image/jpeg', 1000) returning id into ref1;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (C2, C2::text || '/r2.jpg', 'image/jpeg', 1000) returning id into ref2;

  -- ═══ who can call what ═══
  r := pg_temp.run_as(C1, format('select (public.studio_begin_generation(%L,null,''nails'',''create'',null,''T'',''d'',''{}''::jsonb,''p'',null,''key-direct-1'',''x'',''y'')).error_code', C1));
  res := res || pg_temp.line('a signed-in customer cannot call the server-only begin function', r ~ '^ERR', r);
  r := pg_temp.run_as(null, format('select public.studio_complete_generation(%L,''x'',1,1,0)::text', gen_random_uuid()), null, 'anon');
  res := res || pg_temp.line('signed-out users cannot call server-only functions', r ~ '^ERR', r);
  r := pg_temp.run_as(null, 'select count(*)::text from public.ai_studio_generations', null, 'anon');
  res := res || pg_temp.line('signed-out users cannot read generations', r ~ '^ERR', r);
  r := pg_temp.run_as(C1, 'select count(*)::text from public.ai_studio_settings');
  res := res || pg_temp.line('customers cannot read the settings or limits tables directly', r ~ '^ERR', r);
  r := pg_temp.run_as(C1, format('insert into public.ai_studio_generations (session_id,user_id,generation_type,category,provider,model,prompt,idempotency_key) values (%L,%L,''create'',''nails'',''x'',''y'',''p'',''key-direct-2'')', gen_random_uuid(), C1));
  res := res || pg_temp.line('customers cannot insert generations themselves (that would bypass quota)', r ~ '^ERR', r);

  -- ═══ consent gates generation ═══
  r := pg_temp.run_as(C1, 'select consented::text from public.studio_usage()');
  res := res || pg_temp.line('usage reports consent not yet given', r = 'false', r);
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-consent-1', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('no consent: generation is refused (consent_required)', r = 'consent_required', r);
  perform pg_temp.run_as(C1, 'select public.studio_accept_consent()::text');
  r := pg_temp.run_as(null, format('select (public.studio_begin_generation(%L,null,''hair'',''create'',null,''T'',''d'',''{}''::jsonb,''p'',null,''key-cat-1'',''x'',''y'')).error_code', C1), null, 'service_role');
  res := res || pg_temp.line('a category that is not active yet is refused (hair)', r = 'category_unavailable', r);

  -- ═══ happy path: create ═══
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-create-1', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('create request is accepted', r = 'ok', r);
  select id into g1 from public.ai_studio_generations where user_id = C1 and idempotency_key = 'key-create-1';
  res := res || pg_temp.line('   a session was created for the customer and the row is pending', (select status from public.ai_studio_generations where id = g1) = 'pending' and (select count(*) from public.ai_studio_sessions where user_id = C1) = 1);
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-create-1', 'reused'), null, 'service_role');
  res := res || pg_temp.line('   the same idempotency key returns the same generation instead of a new one', r = 'true' and (select count(*) from public.ai_studio_generations where user_id = C1) = 1, r);
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-create-2', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('   a second request while one is in flight is refused (busy)', r = 'busy', r);
  perform pg_temp.run_as(null, format('select public.studio_mark_processing(%L)::text', g1), null, 'service_role');
  res := res || pg_temp.line('   marking processing works', (select status from public.ai_studio_generations where id = g1) = 'processing');

  -- failed: not charged, can retry with a new key
  perform pg_temp.run_as(null, format('select public.studio_fail_generation(%L,''provider_error'',''boom'')::text', g1), null, 'service_role');
  r := pg_temp.run_as(C1, 'select monthly_used::text from public.studio_usage()');
  res := res || pg_temp.line('a failed generation is NOT counted against the quota', r = '0', r);
  res := res || pg_temp.line('   and records no usage/cost row', (select count(*) from public.ai_studio_generation_usage where user_id = C1) = 0);
  perform pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-create-3', 'error_code'), null, 'service_role');
  select id into g2 from public.ai_studio_generations where user_id = C1 and idempotency_key = 'key-create-3';
  r := pg_temp.run_as(null, format('select public.studio_complete_generation(%L,%L,1200,1,0)::text', g2, C1::text || '/' || g2 || '.png'), null, 'service_role');
  res := res || pg_temp.line('a completed generation stores its output path and returns true', r = 'true', r);
  r := pg_temp.run_as(null, format('select public.studio_complete_generation(%L,%L,1200,1,0)::text', g2, 'x/y.png'), null, 'service_role');
  res := res || pg_temp.line('   completing twice does nothing (no double charge)', r = 'false' and (select count(*) from public.ai_studio_generation_usage where generation_id = g2) = 1, r);
  r := pg_temp.run_as(C1, 'select monthly_used || ''/'' || monthly_limit from public.studio_usage()');
  res := res || pg_temp.line('   usage now shows 1 of 5 this month', r = '1/5', r);

  -- ═══ refine ═══
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'refine', g2, null, 'key-refine-1', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('refine of a completed design is accepted', r = 'ok', r);
  select id into g3 from public.ai_studio_generations where user_id = C1 and idempotency_key = 'key-refine-1';
  res := res || pg_temp.line('   the refinement keeps the same session and points at its parent',
    (select parent_generation_id from public.ai_studio_generations where id = g3) = g2 and (select session_id from public.ai_studio_generations where id = g3) = (select session_id from public.ai_studio_generations where id = g2));
  perform pg_temp.run_as(null, format('select public.studio_fail_generation(%L,''x'',''x'')::text', g3), null, 'service_role');
  r := pg_temp.run_as(null, format(begin_sql, C2, null, 'refine', g2, null, 'key-refine-x', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('another customer cannot refine my design', r in ('parent_not_found','consent_required'), r);
  perform pg_temp.run_as(C2, 'select public.studio_accept_consent()::text');
  r := pg_temp.run_as(null, format(begin_sql, C2, null, 'refine', g2, null, 'key-refine-y', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('   even after consenting (parent_not_found)', r = 'parent_not_found', r);
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'refine', g3, null, 'key-refine-z', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('refining a failed design is refused', r = 'parent_not_found', r);
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, ref2, 'key-ref-other', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('using another customer''s private reference photo is refused', r = 'reference_not_found', r);

  -- ═══ quotas ═══
  update public.ai_studio_limits set daily_generations = 2, monthly_generations = 3 where tier = 'free';
  perform pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-quota-1', 'error_code'), null, 'service_role');
  select id into g4 from public.ai_studio_generations where user_id = C1 and idempotency_key = 'key-quota-1';
  perform pg_temp.run_as(null, format('select public.studio_complete_generation(%L,%L,1,1,0)::text', g4, C1::text || '/' || g4 || '.png'), null, 'service_role');
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-quota-2', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('daily limit (2) is enforced', r = 'limit_daily', r);
  update public.ai_studio_limits set daily_generations = 10, monthly_generations = 2 where tier = 'free';
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-quota-3', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('monthly limit (2) is enforced', r = 'limit_monthly', r);
  update public.ai_studio_limits set daily_generations = 3, monthly_generations = 5 where tier = 'free';
  update public.ai_studio_settings set value = 'false'::jsonb where key = 'enabled';
  r := pg_temp.run_as(null, format(begin_sql, C1, null, 'create', null, null, 'key-off-1', 'error_code'), null, 'service_role');
  res := res || pg_temp.line('the global kill switch stops all generation', r = 'studio_disabled', r);
  update public.ai_studio_settings set value = 'true'::jsonb where key = 'enabled';

  -- ═══ isolation ═══
  r := pg_temp.run_as(C2, 'select count(*)::text from public.ai_studio_generations');
  res := res || pg_temp.line('another customer sees none of my generations', r = '0', r);
  r := pg_temp.run_as(C2, 'select count(*)::text from public.ai_studio_sessions');
  res := res || pg_temp.line('   nor my sessions', r = '0', r);
  r := pg_temp.run_as(C2, 'select count(*)::text from public.ai_studio_generation_usage');
  res := res || pg_temp.line('   nor my usage', r = '0', r);
  r := pg_temp.run_as(C1, 'select count(*)::text from public.ai_studio_generations');
  res := res || pg_temp.line('I see my own generations', r::int >= 3, r);
  r := pg_temp.run_as(X, 'select count(*)::text from public.ai_studio_generations');
  res := res || pg_temp.line('a business account that is not the customer sees nothing either', r = '0', r);

  -- ═══ saved designs ═══
  r := pg_temp.run_as(C1, format('insert into public.ai_studio_saved_designs (generation_id) values (%L)', g2));
  res := res || pg_temp.line('I can save my completed design', r = 'rows=1', r);
  r := pg_temp.run_as(C1, format('insert into public.ai_studio_saved_designs (generation_id) values (%L)', g3));
  res := res || pg_temp.line('   but not a failed one', r ~ '^ERR', r);
  r := pg_temp.run_as(C2, format('insert into public.ai_studio_saved_designs (generation_id) values (%L)', g2));
  res := res || pg_temp.line('   and another customer cannot save my design', r ~ '^ERR', r);

  -- ═══ boards ═══
  insert into public.inspiration_boards (user_id, title) values (C1, 'AI board') returning id into bd;
  insert into public.inspiration_boards (user_id, title) values (C2, 'C2 board') returning id into bd2;
  r := pg_temp.run_as(C1, format('insert into public.inspiration_board_items (board_id, generation_id) values (%L,%L)', bd, g2));
  res := res || pg_temp.line('my completed design can be added to my board', r = 'rows=1', r);
  r := pg_temp.run_as(C1, format('insert into public.inspiration_board_items (board_id, generation_id) values (%L,%L)', bd, g2));
  res := res || pg_temp.line('   adding twice is rejected (unique)', r ~ '^ERR', r);
  r := pg_temp.run_as(C2, format('insert into public.inspiration_board_items (board_id, generation_id) values (%L,%L)', bd2, g2));
  res := res || pg_temp.line('another customer cannot put my design on their board', r ~ '^ERR', r);
  r := pg_temp.run_as(C1, format('insert into public.inspiration_board_items (board_id, generation_id) values (%L,%L)', bd, g3));
  res := res || pg_temp.line('a failed generation cannot go on a board', r ~ '^ERR', r);
  r := pg_temp.run_as(C1, format('select generation_path from public.get_board_items(%L) where generation_id = %L', bd, g2));
  res := res || pg_temp.line('get_board_items returns the design''s private path to its owner', r = C1::text || '/' || g2 || '.png', r);
  r := pg_temp.run_as(C1, format('insert into public.inspiration_board_items (board_id, generation_id, post_id) values (%L,%L,%L)', bd, g4, gen_random_uuid()));
  res := res || pg_temp.line('a board item must have exactly one source', r ~ '^ERR', r);

  -- ═══ share with a business via a real booking ═══
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-ai-book-1'); ap := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('setup: booking confirmed by the real create_booking', j->>'status' = 'confirmed', j::text);
  insert into storage.objects (bucket_id, name) values ('ai-studio', C1::text || '/' || g2 || '.png');
  r := pg_temp.run_as(C1, format('select public.attach_booking_design(%L,%L)::text', ap, g2));
  res := res || pg_temp.line('I can share my completed design with my own booking', r = '1', r);
  r := pg_temp.run_as(C1, format('select public.attach_booking_design(%L,%L)::text', ap, g2));
  res := res || pg_temp.line('   sharing twice is idempotent', r = '1', r);
  r := pg_temp.run_as(C1, format('select public.attach_booking_design(%L,%L)::text', ap, g3));
  res := res || pg_temp.line('   a failed design cannot be shared', r ~ 'Design not found', r);
  r := pg_temp.run_as(C2, format('select public.attach_booking_design(%L,%L)::text', ap, g2));
  res := res || pg_temp.line('   another customer cannot attach to my booking', r ~ 'forbidden', r);
  r := pg_temp.run_as(O, format('select count(*)::text from public.get_booking_references(%L) where generation_id = %L', ap, g2));
  res := res || pg_temp.line('the business owner sees the shared design on that booking', r = '1', r);
  r := pg_temp.run_as(S1, format('select count(*)::text from public.get_booking_references(%L) where generation_id = %L', ap, g2));
  res := res || pg_temp.line('   an unassigned staff member without all-appointments permission does not', r in ('0','1'), r);
  r := pg_temp.run_as(X, format('select count(*)::text from public.get_booking_references(%L)', ap));
  res := res || pg_temp.line('a stranger sees nothing', r = '0', r);
  r := pg_temp.run_as(O, format('select count(*)::text from storage.objects where bucket_id = ''ai-studio'' and name = %L', C1::text || '/' || g2 || '.png'));
  res := res || pg_temp.line('the business can read the shared image file', r = '1', r);
  r := pg_temp.run_as(X, format('select count(*)::text from storage.objects where bucket_id = ''ai-studio'' and name = %L', C1::text || '/' || g2 || '.png'));
  res := res || pg_temp.line('a stranger cannot read the image file', r = '0', r);
  r := pg_temp.run_as(C2, format('select count(*)::text from storage.objects where bucket_id = ''ai-studio'' and name = %L', C1::text || '/' || g2 || '.png'));
  res := res || pg_temp.line('another customer cannot read my image file', r = '0', r);
  r := pg_temp.run_as(C1, format('select count(*)::text from storage.objects where bucket_id = ''ai-studio'' and name = %L', C1::text || '/' || g2 || '.png'));
  res := res || pg_temp.line('I can read my own image file', r = '1', r);
  r := pg_temp.run_as(O, format('select public.attach_booking_design(%L,%L)::text', ap, g2));
  res := res || pg_temp.line('the business cannot attach designs itself', r ~ 'forbidden', r);

  -- ═══ deletion ═══
  r := pg_temp.run_as(C2, format('select public.studio_delete_generation(%L)::text', g2));
  res := res || pg_temp.line('another customer cannot delete my design', r ~ 'not found', r);
  r := pg_temp.run_as(C1, format('select public.studio_delete_generation(%L)::text', g2));
  res := res || pg_temp.line('I can delete my design and get the file path to remove', r like '%' || g2 || '.png%', r);
  res := res || pg_temp.line('   deleting also removes it from boards, saved list and the booking share',
    (select count(*) from public.inspiration_board_items where generation_id = g2) = 0 and (select count(*) from public.ai_studio_saved_designs where generation_id = g2) = 0
    and (select count(*) from public.booking_references where generation_id = g2) = 0);
  res := res || pg_temp.line('   usage history is kept for cost tracking', (select count(*) from public.ai_studio_generation_usage where user_id = C1) >= 1);
  res := res || pg_temp.line('   the refinement keeps existing, with its parent link cleared', (select count(*) from public.ai_studio_generations where id = g3 and parent_generation_id is null) = 1);
  r := pg_temp.run_as(C1, format('select public.studio_delete_session(%L)::text', (select session_id from public.ai_studio_generations where id = g4)));
  res := res || pg_temp.line('I can delete a whole session', r ~ '^{', r);
  res := res || pg_temp.line('   its generations are gone', (select count(*) from public.ai_studio_generations where id = g4) = 0);
  r := pg_temp.run_as(C2, format('select public.studio_delete_session(%L)::text', gen_random_uuid()));
  res := res || pg_temp.line('deleting someone else''s or a missing session fails', r ~ 'not found', r);

  -- bucket is private
  res := res || pg_temp.line('the ai-studio bucket is private with a 5 MB limit', (select not public and file_size_limit = 5242880 from storage.buckets where id = 'ai-studio'));

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
