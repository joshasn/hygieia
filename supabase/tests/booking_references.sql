-- Rolled-back test for Phase 8 (booking references). Runs the REAL create_booking / payment / cancel functions.
-- Paste into the SQL editor after applying migration 20261128000008; expect "ERROR: RESULTS (N checks, 0 failures)".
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
  O  uuid := '00000000-0000-4000-8000-0000000000a0'; O2 uuid := '00000000-0000-4000-8000-0000000000a1';
  C1 uuid := '00000000-0000-4000-8000-0000000000a2'; C2 uuid := '00000000-0000-4000-8000-0000000000a3';
  S1 uuid := '00000000-0000-4000-8000-0000000000a4'; S2 uuid := '00000000-0000-4000-8000-0000000000a5'; X uuid := '00000000-0000-4000-8000-0000000000a6';
  biz uuid; biz2 uuid; biz3 uuid; svcA uuid; m1 uuid; m3 uuid; ap_o uuid; cat uuid;
  p_pub uuid; p_draft uuid; p_other uuid; p_unb uuid; r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  j jsonb; r text; res text[] := '{}'; ap uuid; ap_s uuid; pay uuid; k int;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(O2,'o2@hygieia-test.invalid','authenticated','authenticated'),
    (C1,'c1@hygieia-test.invalid','authenticated','authenticated'),(C2,'c2@hygieia-test.invalid','authenticated','authenticated'),
    (S1,'s1@hygieia-test.invalid','authenticated','authenticated'),(S2,'s2@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  select id into cat from public.inspiration_categories where business_id is null and slug = 'nails-gel-nails';
  insert into public.businesses (slug, name, is_published, created_by) values ('t-br-main','Main Studio', true, O) returning id into biz;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-br-other','Other Studio', true, O2) returning id into biz2;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-br-unpub','Unpublished Studio', false, O2) returning id into biz3;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, S1, 'staff'), (biz, S2, 'staff'), (biz2, O2, 'owner');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Gel Set',50000,60) returning id into svcA;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz,'Ana',S1,1) returning id into m1;

  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz,'https://x/pub.jpg','Pub','published',cat,now()) returning id into p_pub;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz,'https://x/draft.jpg','Draft','draft',cat,now()) returning id into p_draft;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz2,'https://x/other.jpg','Other','published',cat,now()) returning id into p_other;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (biz3,'https://x/unb.jpg','Unpub biz','published',cat,now()) returning id into p_unb;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (C1, C1::text || '/r1.jpg', 'image/jpeg', 1000) returning id into r1;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) values (C2, C2::text || '/r2.jpg', 'image/jpeg', 1000) returning id into r2;
  insert into public.customer_references (user_id, storage_path, content_type, size_bytes) select C1, C1::text || '/x' || g || '.jpg', 'image/jpeg', 1000 from generate_series(3,5) g;
  select id into r3 from public.customer_references where storage_path = C1::text || '/x3.jpg'; select id into r4 from public.customer_references where storage_path = C1::text || '/x4.jpg';
  select id into r5 from public.customer_references where storage_path = C1::text || '/x5.jpg';
  insert into storage.objects (bucket_id, name) values ('customer-references', C1::text || '/r1.jpg'), ('customer-references', C2::text || '/r2.jpg');

  -- ═══ attach after a real booking ═══
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-br-0001'); ap := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('setup: booking is confirmed by the real create_booking', j->>'status' = 'confirmed', j::text);
  r := pg_temp.attach(C1, ap, array[p_pub, p_draft, p_other, p_unb, gen_random_uuid()], array[r1, r2]);
  res := res || pg_temp.line('attach keeps published posts and own photos only (pub, other-business pub, own photo = 3)', r = '3', r);
  res := res || pg_temp.line('   draft post, unpublished-business post, unknown id and another customer''s photo are skipped', (select count(*) from public.booking_references where appointment_id = ap) = 3);
  r := pg_temp.attach(C1, ap, array[p_pub], array[r1]);
  res := res || pg_temp.line('   attaching again is idempotent', r = '3', r);
  r := pg_temp.attach(C1, ap, array[]::uuid[], array[r3, r4, r5]);
  res := res || pg_temp.line('   a booking can hold at most 5 references', r ~ 'too_many_references' and (select count(*) from public.booking_references where appointment_id = ap) = 3, r);
  r := pg_temp.attach(C2, ap, array[p_pub], array[]::uuid[]);
  res := res || pg_temp.line('   another customer cannot attach to this booking', r ~ 'forbidden', r);
  r := pg_temp.attach(C1, gen_random_uuid(), array[p_pub], array[]::uuid[]);
  res := res || pg_temp.line('   a booking that does not exist cannot take references', r ~ 'forbidden', r);
  r := pg_temp.run_as(X, format($q$select public.attach_booking_references(%L,array[%L]::uuid[],'{}')::text$q$, ap, p_pub));
  res := res || pg_temp.line('   a stranger cannot attach', r ~ 'forbidden', r);
  r := pg_temp.run_as(null, format($q$select public.attach_booking_references(%L,'{}','{}')::text$q$, ap), null, 'anon');
  res := res || pg_temp.line('   signed-out users cannot call it at all', r ~ '^ERR', r);

  -- ═══ who can read ═══
  res := res || pg_temp.line('read: the customer sees their 3 references', pg_temp.nrefs(C1, ap) = '3', pg_temp.nrefs(C1, ap));
  res := res || pg_temp.line('   the business owner sees them', pg_temp.nrefs(O, ap) = '3', pg_temp.nrefs(O, ap));
  res := res || pg_temp.line('   another customer sees nothing', pg_temp.nrefs(C2, ap) = '0', pg_temp.nrefs(C2, ap));
  res := res || pg_temp.line('   a stranger sees nothing', pg_temp.nrefs(X, ap) = '0', pg_temp.nrefs(X, ap));
  res := res || pg_temp.line('   another business''s owner sees nothing', pg_temp.nrefs(O2, ap) = '0', pg_temp.nrefs(O2, ap));
  res := res || pg_temp.line('   staff who are not assigned and cannot view all bookings see nothing', pg_temp.nrefs(S2, ap) = '0', pg_temp.nrefs(S2, ap));
  res := res || pg_temp.line('   signed-out users see nothing', pg_temp.run_as(null, format($q$select count(*)::text from public.get_booking_references(%L)$q$, ap), null, 'anon') in ('0') or pg_temp.run_as(null, format($q$select count(*)::text from public.get_booking_references(%L)$q$, ap), null, 'anon') ~ '^ERR');
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svcA, C1, pg_temp.at_(d1,'13:00'), pg_temp.at_(d1,'14:00'), m1, pg_temp.at_(d1,'13:00'), pg_temp.at_(d1,'14:00'), 'HYG-BRSTF1', 'confirmed', m1, 50000) returning id into ap_s;
  perform pg_temp.attach(C1, ap_s, array[p_pub], array[]::uuid[]);
  res := res || pg_temp.line('   the assigned professional sees the references on their own booking', pg_temp.nrefs(S1, ap_s) = '1', pg_temp.nrefs(S1, ap_s));
  res := res || pg_temp.line('   the professional the booking engine assigned (Ana) sees them on that booking', pg_temp.nrefs(S1, ap) = '3', pg_temp.nrefs(S1, ap));
  insert into public.staff_members (business_id, display_name, sort_order, is_active) values (biz,'Ben',2,false) returning id into m3;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svcA, C1, pg_temp.at_(d1,'17:00'), pg_temp.at_(d1,'18:00'), m3, pg_temp.at_(d1,'17:00'), pg_temp.at_(d1,'18:00'), 'HYG-BRSTF2', 'confirmed', m3, 50000) returning id into ap_o;
  perform pg_temp.attach(C1, ap_o, array[p_pub], array[]::uuid[]);
  res := res || pg_temp.line('   but not on a booking assigned to someone else', pg_temp.nrefs(S1, ap_o) = '0', pg_temp.nrefs(S1, ap_o));
  r := pg_temp.run_as(C2, $q$select count(*)::text from public.booking_references$q$);
  res := res || pg_temp.line('   direct table reads follow the same rule (other customer: 0)', r = '0', r);
  r := pg_temp.run_as(C1, format($q$select count(*)::text from public.booking_references where appointment_id = %L$q$, ap));
  res := res || pg_temp.line('   direct table reads follow the same rule (customer: 3)', r = '3', r);
  r := pg_temp.run_as(C1, format($q$insert into public.booking_references (appointment_id, user_id, post_id) values (%L,%L,%L)$q$, ap_s, C1, p_other));
  res := res || pg_temp.line('   clients cannot write the table directly', r ~ '^ERR', r);
  r := pg_temp.run_as(C1, format($q$delete from public.booking_references where appointment_id = %L$q$, ap));
  res := res || pg_temp.line('   clients cannot delete from the table directly', r ~ '^ERR', r);

  -- ═══ private photos ═══
  r := pg_temp.run_as(O, format($q$select count(*)::text from storage.objects where bucket_id='customer-references' and name = %L$q$, C1::text || '/r1.jpg'));
  res := res || pg_temp.line('photos: the business can open the photo the customer attached', r = '1', r);
  r := pg_temp.run_as(O, format($q$select count(*)::text from storage.objects where bucket_id='customer-references' and name = %L$q$, C2::text || '/r2.jpg'));
  res := res || pg_temp.line('   but not another customer''s private photo', r = '0', r);
  r := pg_temp.run_as(O, format($q$select count(*)::text from public.customer_references where id in (%L,%L)$q$, r1, r2));
  res := res || pg_temp.line('   and only the shared photo row is readable (1 of 2)', r = '1', r);
  r := pg_temp.run_as(S2, format($q$select count(*)::text from storage.objects where bucket_id='customer-references' and name = %L$q$, C1::text || '/r1.jpg'));
  res := res || pg_temp.line('   unassigned staff cannot open it', r = '0', r);
  r := pg_temp.run_as(C2, format($q$select count(*)::text from storage.objects where bucket_id='customer-references' and name = %L$q$, C1::text || '/r1.jpg'));
  res := res || pg_temp.line('   another customer cannot open it', r = '0', r);
  r := pg_temp.run_as(C2, format($q$select public.detach_booking_reference(%L)::text$q$, (select id from public.booking_references where appointment_id = ap and reference_id = r1)));
  res := res || pg_temp.line('   another customer cannot remove the reference', r ~ 'forbidden', r);
  r := pg_temp.run_as(C1, format($q$select public.detach_booking_reference(%L)::text$q$, (select id from public.booking_references where appointment_id = ap and reference_id = r1)));
  res := res || pg_temp.line('   the customer can remove it', r !~ '^ERR', r);
  r := pg_temp.run_as(O, format($q$select count(*)::text from storage.objects where bucket_id='customer-references' and name = %L$q$, C1::text || '/r1.jpg'));
  res := res || pg_temp.line('   and the business loses access to the photo straight away', r = '0', r);


  -- ═══ double booking ═══
  j := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-br-0002');
  res := res || pg_temp.line('double booking: a second customer cannot take the same slot', j->>'reason' = 'conflict' and j->>'appointment_id' is null, j::text);
  res := res || pg_temp.line('   no appointment exists to attach to, so no reference can be created', not exists (select 1 from public.appointments where customer_user_id = C2)
        and pg_temp.attach(C2, gen_random_uuid(), array[p_pub], array[]::uuid[]) ~ 'forbidden');
  res := res || pg_temp.line('   the first customer''s references are untouched', (select count(*) from public.booking_references where appointment_id = ap) = 2);

  -- ═══ failed / lapsed payment ═══
  update public.booking_settings set deposit_type = 'percentage', deposit_value = 30 where business_id = biz;
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'15:00'), 'key-br-0003'); pay := (j->>'payment_id')::uuid; ap_s := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('payment: deposit booking waits for payment', j->>'status' = 'pending_payment', j::text);
  perform pg_temp.attach(C1, ap_s, array[p_pub], array[r3]);
  res := res || pg_temp.line('   references can be attached while payment is pending', (select count(*) from public.booking_references where appointment_id = ap_s) = 2);
  r := pg_temp.pay('evt-br-fail', 'failed', pay, null);
  res := res || pg_temp.line('   a failed attempt keeps the booking and references while the customer can retry', (select count(*) from public.booking_references where appointment_id = ap_s) = 2, r);
  r := pg_temp.pay('evt-br-cancel', 'cancelled', pay, null);
  res := res || pg_temp.line('   a cancelled or expired payment releases the slot AND removes the references', (select status::text from public.appointments where id = ap_s) = 'expired'
        and (select count(*) from public.booking_references where appointment_id = ap_s) = 0, r);
  r := pg_temp.attach(C1, ap_s, array[p_pub], array[]::uuid[]);
  res := res || pg_temp.line('   nothing can be attached to a lost booking', r ~ 'booking_not_active', r);
  res := res || pg_temp.line('   the private photo is no longer reachable by the business', pg_temp.run_as(O, format($q$select count(*)::text from public.customer_references where id = %L$q$, r3)) = '0');
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'16:00'), 'key-br-0004'); pay := (j->>'payment_id')::uuid; ap_s := (j->>'appointment_id')::uuid;
  perform pg_temp.attach(C1, ap_s, array[p_pub], array[]::uuid[]);
  r := pg_temp.pay('evt-br-paid', 'paid', pay, 15000);
  res := res || pg_temp.line('   a verified payment confirms the booking and keeps its references', r = 'confirmed' and (select count(*) from public.booking_references where appointment_id = ap_s) = 1, r);

  -- ═══ cancellation / completion ═══
  r := pg_temp.run_as(C1, format($q$select public.cancel_booking(%L,'plans changed')::text$q$, ap_s));
  res := res || pg_temp.line('cancel: cancelling a booking removes its references', (select count(*) from public.booking_references where appointment_id = ap_s) = 0, r);
  res := res || pg_temp.line('   other bookings keep theirs', (select count(*) from public.booking_references where appointment_id = ap) = 2);
  update public.appointments set status = 'completed' where id = ap;
  res := res || pg_temp.line('   a completed booking keeps its references (history)', (select count(*) from public.booking_references where appointment_id = ap) = 2);
  r := pg_temp.attach(C1, ap, array[p_other], array[]::uuid[]);
  res := res || pg_temp.line('   but nothing new can be attached once it is completed', r ~ 'booking_not_active', r);

  -- ═══ archived posts ═══
  perform set_config('request.jwt.claims', json_build_object('sub', O, 'role', 'authenticated')::text, true);   -- act as the business owner for this step
  update public.inspiration_media set status = 'archived' where id = p_pub;
  r := pg_temp.run_as(O, format($q$select (post_available and image_url is not null)::text from public.get_booking_references(%L) where post_id = %L$q$, ap, p_pub));
  res := res || pg_temp.line('archived: the business still sees the look that was requested', r = 'true', r);
  r := pg_temp.run_as(C1, format($q$select (post_available or image_url is not null)::text from public.get_booking_references(%L) where post_id = %L$q$, ap, p_pub));
  res := res || pg_temp.line('   the customer sees it marked unavailable, with no image', r = 'false', r);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
