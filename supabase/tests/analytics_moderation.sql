-- Rolled-back test for Phase 9 (analytics, reports, moderation).
-- Paste into the SQL editor after applying migration 20261128000009; expect "ERROR: RESULTS (N checks, 0 failures)".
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
  O  uuid := '00000000-0000-4000-8000-0000000000b0'; O2 uuid := '00000000-0000-4000-8000-0000000000b1';
  C1 uuid := '00000000-0000-4000-8000-0000000000b2'; C2 uuid := '00000000-0000-4000-8000-0000000000b3'; C3 uuid := '00000000-0000-4000-8000-0000000000b4';
  S1 uuid := '00000000-0000-4000-8000-0000000000b5'; M uuid := '00000000-0000-4000-8000-0000000000b6'; A uuid := '00000000-0000-4000-8000-0000000000b7'; X uuid := '00000000-0000-4000-8000-0000000000b8';
  biz uuid; biz2 uuid; biz3 uuid; svcA uuid; m1 uuid; cat uuid; p1 uuid; p2 uuid; p_draft uuid; p_unb uuid; p_o2 uuid; board uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  j jsonb; r text; res text[] := '{}'; ap1 uuid; ap2 uuid; k int; raw bigint; got bigint; rep uuid;
begin
  insert into auth.users (id, email, aud, role) select u, 'u' || right(u::text, 2) || '@hygieia-test.invalid', 'authenticated', 'authenticated' from unnest(array[O,O2,C1,C2,C3,S1,M,A,X]) u;
  insert into public.admin_users (user_id, role) values (A, 'admin');
  select id into cat from public.inspiration_categories where business_id is null and slug = 'nails-gel-nails';
  insert into public.businesses (slug, name, is_published, created_by) values ('t-an-main','Main Studio', true, O) returning id into biz;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-an-other','Other Studio', true, O2) returning id into biz2;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-an-unpub','Unpublished Studio', false, O2) returning id into biz3;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, S1, 'staff'), (biz, M, 'manager'), (biz2, O2, 'owner');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Gel Set',50000,60) returning id into svcA;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz,'Ana',S1,1) returning id into m1;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz,'https://x/1.jpg','Owner post','published',cat,now()) returning id into p1;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at, staff_user_id) values (biz,'https://x/2.jpg','Staff post','published',cat,now(),S1) returning id into p2;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz,'https://x/d.jpg','Draft','draft',cat,now()) returning id into p_draft;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz3,'https://x/u.jpg','Unpub biz','published',cat,now()) returning id into p_unb;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz2,'https://x/o2.jpg','Other biz','published',cat,now()) returning id into p_o2;

  -- ═══ recording events ═══
  r := pg_temp.run_as(null, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'view'), null, 'anon');
  res := res || pg_temp.line('signed-out visitors cannot record events', r ~ 'permission denied', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L,%L,%L,%L]::uuid[], %L)::text', p1, p2, p_draft, p_unb, 'view'));
  res := res || pg_temp.line('a view records published posts of published businesses only (2 of 4)', r = '2', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'view'));
  res := res || pg_temp.line('the same person viewing the same post again within 30 min is not counted twice', r = '0', r);
  r := pg_temp.run_as(C2, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'view'));
  res := res || pg_temp.line('a different person''s view is counted', r = '1', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'share'))
    || pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'service_click'))
    || pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'profile_click'));
  res := res || pg_temp.line('share, service click and profile click are each recorded', r = '111', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L,%L]::uuid[], %L)::text', p1, p2, 'search_appearance'));
  res := res || pg_temp.line('search appearances record in one call', r = '2', r);
  r := pg_temp.run_as(O, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'view'));
  res := res || pg_temp.line('the business''s own team does not inflate its numbers', r = '0', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p1, 'booking_confirmed'));
  res := res || pg_temp.line('conversion events cannot be forged by the client (unknown type rejected)', r ~ 'Unknown event type', r);
  r := pg_temp.run_as(C1, format('select public.record_inspiration_events(array(select gen_random_uuid() from generate_series(1,51)), %L)::text', 'view'));
  res := res || pg_temp.line('more than 50 posts in one call is rejected', r ~ 'Too many posts', r);
  r := pg_temp.run_as(C1, 'select count(*)::text from public.inspiration_events');
  res := res || pg_temp.line('customers cannot read the raw events table', r ~ 'permission denied', r);
  r := pg_temp.run_as(C1, format('insert into public.inspiration_events (post_id, business_id, user_id, event_type) values (%L,%L,%L,%L)', p1, biz, C1, 'view'));
  res := res || pg_temp.line('customers cannot write the raw events table', r ~ 'permission denied', r);
  insert into public.inspiration_events (post_id, business_id, user_id, event_type) select p1, biz, C3, 'view' from generate_series(1,600);
  r := pg_temp.run_as(C3, format('select public.record_inspiration_events(array[%L]::uuid[], %L)::text', p2, 'view'));
  res := res || pg_temp.line('hourly volume cap stops event flooding', r ~ 'Too many events', r);
  delete from public.inspiration_events where user_id = C3;

  -- ═══ saves + real bookings ═══
  insert into public.inspiration_boards (user_id, title) values (C2, 'Nails') returning id into board;
  insert into public.inspiration_board_items (board_id, post_id) values (board, p1);
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-an-0001'); ap1 := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('setup: confirmed booking', j->>'status' = 'confirmed', j::text);
  perform pg_temp.attach(C1, ap1, array[p1], array[]::uuid[]);
  j := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'13:00'), 'key-an-0002'); ap2 := (j->>'appointment_id')::uuid;
  perform pg_temp.attach(C2, ap2, array[p1], array[]::uuid[]);
  r := pg_temp.run_as(C2, format($q$select public.cancel_booking(%L,'plans changed')::text$q$, ap2));

  -- ═══ analytics ═══
  r := pg_temp.run_as(O, format($q$select concat_ws(',', views, unique_viewers, saves, shares, service_clicks, profile_clicks, search_appearances, bookings_started, bookings_confirmed)
        from public.post_analytics(%L, 30) where post_id = %L$q$, biz, p1));
  res := res || pg_temp.line('owner sees correct numbers for a post (views 2, viewers 2, saves 1, share 1, svc 1, profile 1, search 1, started 1, confirmed 1)', r = '2,2,1,1,1,1,1,1,1', r);
  res := res || pg_temp.line('   a cancelled booking''s reference no longer counts (purged)', (select count(*) from public.booking_references where appointment_id = ap2) = 0);
  -- reconcile the dashboard with the raw rows
  select count(*) into raw from public.inspiration_events where business_id = biz and event_type = 'view';
  perform set_config('request.jwt.claims', json_build_object('sub', O, 'role', 'authenticated')::text, true);
  select coalesce(sum(a.views),0) into got from public.post_analytics(biz, 30) a;
  res := res || pg_temp.line('dashboard views reconcile with raw event rows', got = raw, got || ' vs ' || raw);
  select count(*) into raw from public.inspiration_events where business_id = biz and event_type in ('share','service_click','profile_click','search_appearance');
  select coalesce(sum(a.shares + a.service_clicks + a.profile_clicks + a.search_appearances),0) into got from public.post_analytics(biz, 30) a;
  res := res || pg_temp.line('dashboard shares/clicks/search appearances reconcile with raw rows', got = raw, got || ' vs ' || raw);
  select count(*) into raw from public.inspiration_board_items i join public.inspiration_media p on p.id = i.post_id where p.business_id = biz;
  select coalesce(sum(a.saves),0) into got from public.post_analytics(biz, 30) a;
  res := res || pg_temp.line('dashboard saves reconcile with board items', got = raw, got || ' vs ' || raw);
  select count(distinct r.appointment_id) into raw from public.booking_references r join public.inspiration_media p on p.id = r.post_id where p.business_id = biz;
  select coalesce(sum(a.bookings_started),0) into got from public.post_analytics(biz, 30) a;
  res := res || pg_temp.line('dashboard bookings reconcile with booking_references', got = raw, got || ' vs ' || raw);
  perform set_config('request.jwt.claims', '', true);

  -- window
  update public.inspiration_events set created_at = now() - interval '40 days' where post_id = p1 and user_id = C2 and event_type = 'view';
  r := pg_temp.run_as(O, format('select views::text from public.post_analytics(%L, 30) where post_id = %L', biz, p1));
  res := res || pg_temp.line('a 30-day window excludes older events', r = '1', r);
  r := pg_temp.run_as(O, format('select views::text from public.post_analytics(%L, 60) where post_id = %L', biz, p1));
  res := res || pg_temp.line('a 60-day window includes them', r = '2', r);
  r := pg_temp.run_as(O, format('select views::text from public.post_analytics(%L, 100000) where post_id = %L', biz, p1));
  res := res || pg_temp.line('the window is capped at a year (no error)', r ~ '^[0-9]+$', r);

  -- who may see analytics
  r := pg_temp.run_as(M, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('a manager sees every post (3)', r = '3', r);
  r := pg_temp.run_as(S1, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('a staff member sees only their own work (1)', r = '1', r);
  r := pg_temp.run_as(S1, format('select concat_ws(%L, views, search_appearances) from public.post_analytics(%L, 30)', ',', biz));
  res := res || pg_temp.line('   with the right numbers (1 view, 1 search appearance)', r = '1,1', r);
  r := pg_temp.run_as(X, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('a stranger is refused', r ~ 'forbidden', r);
  r := pg_temp.run_as(C1, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('a customer is refused', r ~ 'forbidden', r);
  r := pg_temp.run_as(O2, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('another business''s owner is refused', r ~ 'forbidden', r);
  r := pg_temp.run_as(null, format('select count(*)::text from public.post_analytics(%L, 30)', biz), null, 'anon');
  res := res || pg_temp.line('signed-out users are refused', r ~ 'permission denied', r);

  -- ═══ reports ═══
  r := pg_temp.run_as(C1, format($q$select public.report_post(%L,'misleading','Not their work')::text$q$, p1));
  res := res || pg_temp.line('a customer can report a published post', r = 'ok' or r = '', r);
  perform pg_temp.run_as(C1, format($q$select public.report_post(%L,'copyright')::text$q$, p1));
  res := res || pg_temp.line('   reporting the same post twice keeps one open report', (select count(*) from public.content_reports where post_id = p1 and reporter_id = C1) = 1);
  r := pg_temp.run_as(C1, format($q$select public.report_post(%L,'misleading')::text$q$, p_draft));
  res := res || pg_temp.line('   a draft post cannot be reported (not visible)', r ~ 'Post not found', r);
  r := pg_temp.run_as(C1, format($q$select public.report_post(%L,'misleading')::text$q$, p_unb));
  res := res || pg_temp.line('   a post of an unpublished business cannot be reported', r ~ 'Post not found', r);
  r := pg_temp.run_as(C1, format($q$select public.report_post(%L,'spam')::text$q$, p2));
  res := res || pg_temp.line('   an unknown reason is rejected', r ~ 'Choose a reason', r);
  r := pg_temp.run_as(O, format($q$select public.report_post(%L,'misleading')::text$q$, p1));
  res := res || pg_temp.line('   a business cannot report its own post', r ~ 'own business', r);
  r := pg_temp.run_as(null, format($q$select public.report_post(%L,'misleading')::text$q$, p1), null, 'anon');
  res := res || pg_temp.line('   signed-out users cannot report', r ~ 'permission denied', r);
  perform pg_temp.run_as(C2, format($q$select public.report_post(%L,'inappropriate',%L)::text$q$, p1, repeat('x', 900)));
  res := res || pg_temp.line('   long details are cut to 500 characters', (select char_length(details) from public.content_reports where post_id = p1 and reporter_id = C2) = 500);
  perform pg_temp.run_as(C1, format($q$select public.report_post(%L,'no_consent')::text$q$, p2));
  insert into public.content_reports (post_id, business_id, reporter_id, reason, status) select p_o2, biz2, C3, 'other', 'dismissed' from generate_series(1,10);
  r := pg_temp.run_as(C3, format($q$select public.report_post(%L,'other')::text$q$, p1));
  res := res || pg_temp.line('   a daily limit of 10 reports applies', r ~ 'Too many reports', r);
  r := pg_temp.run_as(C1, 'select count(*)::text from public.content_reports');
  res := res || pg_temp.line('a customer sees only their own reports (2)', r = '2', r);
  r := pg_temp.run_as(O, 'select count(*)::text from public.content_reports');
  res := res || pg_temp.line('the reported business cannot see reports or reporters (0)', r = '0', r);

  -- ═══ admin queue + actions ═══
  r := pg_temp.run_as(A, 'select count(*)::text from public.admin_report_queue()');
  res := res || pg_temp.line('admin queue lists reported posts (2)', r = '2', r);
  r := pg_temp.run_as(A, format('select report_count::text from public.admin_report_queue() where post_id = %L', p1));
  res := res || pg_temp.line('   with the report count per post (2)', r = '2', r);
  r := pg_temp.run_as(O, 'select count(*)::text from public.admin_report_queue()');
  res := res || pg_temp.line('a business owner cannot open the queue', r ~ 'forbidden', r);
  r := pg_temp.run_as(C1, format($q$select public.moderate_post(%L,'take_down','x')::text$q$, p1));
  res := res || pg_temp.line('a customer cannot moderate', r ~ 'forbidden', r);
  r := pg_temp.run_as(O, format($q$select public.moderate_post(%L,'take_down','x')::text$q$, p1));
  res := res || pg_temp.line('a business owner cannot moderate', r ~ 'forbidden', r);
  r := pg_temp.run_as(A, format($q$select public.moderate_post(%L,'take_down')::text$q$, p1));
  res := res || pg_temp.line('a takedown needs a note', r ~ 'Add a note', r);
  r := pg_temp.run_as(A, format($q$select public.moderate_post(%L,'take_down','Not the studio''s own work')::text$q$, p1));
  res := res || pg_temp.line('admin can take a post down', r = 'ok' or r = '', r);
  res := res || pg_temp.line('   the post is rejected and held', (select status = 'rejected' and moderation_hold from public.inspiration_media where id = p1));
  res := res || pg_temp.line('   its reports are marked actioned', (select count(*) from public.content_reports where post_id = p1 and status = 'actioned') = 2 and (select count(*) from public.content_reports where post_id = p1 and status = 'open') = 0);
  res := res || pg_temp.line('   the action is logged', (select count(*) from public.moderation_actions where post_id = p1 and action = 'take_down' and admin_id = A) = 1);
  res := res || pg_temp.line('   the owner is notified', (select count(*) from public.notifications where user_id = O and type = 'portfolio_moderation') = 1);
  r := pg_temp.run_as(null, format('select count(*)::text from public.inspiration_media where id = %L', p1), null, 'anon');
  res := res || pg_temp.line('   the public can no longer see it', r = '0', r);
  r := pg_temp.run_as(O, format($q$update public.inspiration_media set status = 'published' where id = %L$q$, p1));
  res := res || pg_temp.line('the owner cannot republish a held post', r ~ 'removed by HYGIEIA moderation', r);
  r := pg_temp.run_as(O, format($q$update public.inspiration_media set moderation_hold = false, status = 'published' where id = %L$q$, p1));
  res := res || pg_temp.line('   nor clear the hold while republishing', r ~ 'removed by HYGIEIA moderation', r);
  perform pg_temp.run_as(O, format($q$update public.inspiration_media set moderation_hold = false where id = %L$q$, p1));
  res := res || pg_temp.line('   nor clear the hold on its own (the change is ignored)', (select moderation_hold from public.inspiration_media where id = p1));
  r := pg_temp.run_as(A, format($q$select public.moderate_post(%L,'restore')::text$q$, p2));
  res := res || pg_temp.line('restoring a post that is not held is refused', r ~ 'not under a moderation hold', r);
  r := pg_temp.run_as(A, format($q$select public.moderate_post(%L,'restore','Reviewed, consent confirmed')::text$q$, p1));
  res := res || pg_temp.line('admin can restore a held post to draft', (select status = 'draft' and not moderation_hold from public.inspiration_media where id = p1), r);
  r := pg_temp.run_as(O, format($q$update public.inspiration_media set status = 'published' where id = %L$q$, p1));
  res := res || pg_temp.line('   and the owner can then publish it again', r = 'rows=1', r);
  r := pg_temp.run_as(A, format($q$select public.moderate_post(%L,'dismiss','No issue found')::text$q$, p2));
  res := res || pg_temp.line('admin can dismiss reports (post stays live)', (select status = 'published' from public.inspiration_media where id = p2)
      and (select count(*) from public.content_reports where post_id = p2 and status = 'dismissed') = 1, r);
  r := pg_temp.run_as(S1, format($q$update public.inspiration_media set title = 'x' where id = %L$q$, p2));
  res := res || pg_temp.line('staff still cannot edit published work (existing rule intact)', r ~ 'Published or closed work', r);
  r := pg_temp.run_as(O, format('select count(*)::text from public.post_analytics(%L, 30)', biz));
  res := res || pg_temp.line('analytics keep working after moderation (3 posts)', r = '3', r);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
