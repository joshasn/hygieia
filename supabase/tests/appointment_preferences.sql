-- Rolled-back test for Pre-Appointment Preferences. Apply migration 20261128000012 first; expect "ERROR: RESULTS (N checks, 0 failures)".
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
create or replace function pg_temp.save(p_uid uuid, p_appt uuid, p_styles text[], p_opts jsonb, p_exp text, p_notes text) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select public.save_appointment_preferences(%L,%L::text[],%L::jsonb,%L,%L)::text', p_appt, p_styles, p_opts, p_exp, p_notes)) $$;
create or replace function pg_temp.get(p_uid uuid, p_appt uuid) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select count(*)::text from public.get_appointment_preferences(%L)', p_appt)) $$;

do $test$
declare
  O  uuid := '00000000-0000-4000-8000-0000000000c0'; C1 uuid := '00000000-0000-4000-8000-0000000000c1'; C2 uuid := '00000000-0000-4000-8000-0000000000c2';
  S1 uuid := '00000000-0000-4000-8000-0000000000c3'; S2 uuid := '00000000-0000-4000-8000-0000000000c4'; M uuid := '00000000-0000-4000-8000-0000000000c5';
  biz uuid; svcA uuid; st1 uuid; st2 uuid; ap uuid; ref1 uuid; nn int;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  j jsonb; r text; res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(C1,'c1@hygieia-test.invalid','authenticated','authenticated'),
    (C2,'c2@hygieia-test.invalid','authenticated','authenticated'),(S1,'s1@hygieia-test.invalid','authenticated','authenticated'),
    (S2,'s2@hygieia-test.invalid','authenticated','authenticated'),(M,'m@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-pref-main','Pref Test Studio', true, O) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, S1, 'staff'), (biz, S2, 'staff'), (biz, M, 'manager');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes, category_id) values (biz,'Gel Set',50000,60,(select id from public.business_categories where slug='nails')) returning id into svcA;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz,'Ana',S1,1) returning id into st1;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz,'Bea',S2,2) returning id into st2;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (C1, C1::text || '/r1.jpg', 'image/jpeg', 1000) returning id into ref1;

  j := pg_temp.book(C1, biz, svcA, st1, pg_temp.at_(d1,'10:00'), 'key-pref-1'); ap := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('booking works without any preferences (skippable)', ap is not null and not exists (select 1 from public.appointment_preferences where appointment_id = ap), j::text);

  -- 1. customer saves
  r := pg_temp.save(C1, ap, array['Almond','Chrome'], '{"shape":"almond","length":"medium","finish":["glossy"]}', 'open_to_recommendations', 'No acrylic please');
  res := res || pg_temp.line('customer can save preferences for their booking', r like '%"ok": true%', r);
  r := pg_temp.get(C1, ap);
  res := res || pg_temp.line('customer reads their own preferences', r = '1', r);
  -- 2. other customer
  r := pg_temp.save(C2, ap, '{}', '{}', null, 'hijack');
  res := res || pg_temp.line('another customer cannot save to this booking', r like 'ERR%', r);
  res := res || pg_temp.line('another customer cannot read it', pg_temp.get(C2, ap) = '0', pg_temp.get(C2, ap));
  r := pg_temp.run_as(C2, 'select count(*)::text from public.appointment_preferences');
  res := res || pg_temp.line('another customer sees nothing through the table', r = '0', r);
  -- 3. team access
  res := res || pg_temp.line('owner can view', pg_temp.get(O, ap) = '1', pg_temp.get(O, ap));
  res := res || pg_temp.line('manager can view', pg_temp.get(M, ap) = '1', pg_temp.get(M, ap));
  res := res || pg_temp.line('assigned staff can view', pg_temp.get(S1, ap) = '1', pg_temp.get(S1, ap));
  res := res || pg_temp.line('other staff cannot view', pg_temp.get(S2, ap) = '0', pg_temp.get(S2, ap));
  r := pg_temp.run_as(S2, 'select count(*)::text from public.appointment_preferences');
  res := res || pg_temp.line('other staff see nothing through the table', r = '0', r);
  -- 4. mark reviewed
  r := pg_temp.run_as(S2, format('select public.mark_preferences_reviewed(%L)::text', ap));
  res := res || pg_temp.line('other staff cannot mark reviewed', r like 'ERR%', r);
  r := pg_temp.run_as(C1, format('select public.mark_preferences_reviewed(%L)::text', ap));
  res := res || pg_temp.line('the customer cannot mark reviewed', r like 'ERR%', r);
  r := pg_temp.run_as(S1, format('select public.mark_preferences_reviewed(%L)::text', ap));
  res := res || pg_temp.line('assigned staff can mark reviewed', r not like 'ERR%' and (select reviewed_at is not null from public.appointment_preferences where appointment_id = ap), r);
  -- 5. direct writes are blocked
  r := pg_temp.run_as(C1, format('update public.appointment_preferences set notes = ''x'' where appointment_id = %L', ap));
  res := res || pg_temp.line('customers cannot write the table directly', r like 'ERR%', r);
  r := pg_temp.run_as(null, 'select count(*)::text from public.appointment_preferences', null, 'anon');
  res := res || pg_temp.line('signed-out users cannot read (error or zero rows)', r like 'ERR%' or r = '0', r);
  -- 6. validation
  r := pg_temp.save(C1, ap, '{}', '{}', 'whatever', null);
  res := res || pg_temp.line('invalid expectation rejected', r like 'ERR%', r);
  r := pg_temp.save(C1, ap, '{}', '{}', null, repeat('x', 1001));
  res := res || pg_temp.line('over-long notes rejected', r like 'ERR%', r);
  r := pg_temp.save(C1, ap, array['a','b','c','d','e','f','g'], '{}', null, null);
  res := res || pg_temp.line('too many styles rejected', r like 'ERR%', r);
  -- 7. business-defined options
  perform pg_temp.run_as(O, format('select public.set_preference_option(%L,''nails'',''shape'',true,array[''square'',''almond''])', biz));
  perform pg_temp.run_as(O, format('select public.set_preference_option(%L,''nails'',''complexity'',false,''{}''::text[])', biz));
  r := pg_temp.save(C1, ap, '{}', '{"shape":"stiletto"}', null, null);
  res := res || pg_temp.line('a choice the business does not offer is rejected', r like 'ERR%', r);
  r := pg_temp.save(C1, ap, '{}', '{"complexity":"high"}', null, null);
  res := res || pg_temp.line('a field the business disabled is rejected', r like 'ERR%', r);
  r := pg_temp.run_as(S1, format('select public.set_preference_option(%L,''nails'',''shape'',true,''{}''::text[])', biz));
  res := res || pg_temp.line('staff cannot change business options', r like 'ERR%', r);
  r := pg_temp.save(C1, ap, '{}', '{"shape":"square"}', 'close_to_reference', 'Edited');
  res := res || pg_temp.line('an allowed choice is accepted', r like '%"ok": true%', r);
  -- 8. edit resets review, changes nothing about the booking
  res := res || pg_temp.line('editing clears the reviewed flag', (select reviewed_at is null from public.appointment_preferences where appointment_id = ap));
  res := res || pg_temp.line('editing never changes service, price or time', exists (select 1 from public.appointments a where a.id = ap and a.service_id = svcA and a.starts_at = pg_temp.at_(d1,'10:00')));
  -- 9. notifications: one on create, edits throttled
  select count(*) into nn from public.notifications where appointment_id = ap and type = 'preferences' and user_id = S1;
  res := res || pg_temp.line('assigned staff notified once despite several edits', nn = 1, nn::text);
  res := res || pg_temp.line('owner notified', exists (select 1 from public.notifications where appointment_id = ap and type = 'preferences' and user_id = O));
  res := res || pg_temp.line('unassigned staff not notified', not exists (select 1 from public.notifications where appointment_id = ap and type = 'preferences' and user_id = S2));
  -- 10. images follow the existing private-reference rules
  r := pg_temp.run_as(C1, format('select public.attach_booking_references(%L,''{}''::uuid[],array[%L]::uuid[])::text', ap, ref1));
  res := res || pg_temp.line('customer can attach a private photo', r not like 'ERR%', r);
  r := pg_temp.run_as(S2, format('select count(*)::text from public.get_booking_references(%L)', ap));
  res := res || pg_temp.line('unassigned staff cannot see the photo', r = '0', r);
  r := pg_temp.run_as(S1, format('select count(*)::text from public.get_booking_references(%L)', ap));
  res := res || pg_temp.line('assigned staff can see the photo', r = '1', r);
  -- 11. cancelled bookings can no longer be edited, photos purged, history kept
  perform pg_temp.run_as(C1, format('select public.cancel_booking(%L,''test'')::text', ap));
  r := pg_temp.save(C1, ap, '{}', '{}', null, 'late');
  res := res || pg_temp.line('cancelled bookings cannot be edited', r like 'ERR%', r);
  res := res || pg_temp.line('photos are removed on cancellation', not exists (select 1 from public.booking_references where appointment_id = ap));
  res := res || pg_temp.line('preference history is kept', exists (select 1 from public.appointment_preferences where appointment_id = ap));

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
