-- HYGIEIA — multi-staff workspaces: invitations, roles/permissions, schedules, time off, assignment, removal,
-- multi-business isolation. One transaction that ALWAYS rolls back (ends by raising the report as an exception).
-- Paste into the Supabase SQL editor and Run. Expect "ERROR: RESULTS (N checks, 0 failures)" then PASS lines.
-- Requires migrations 0008 and 0009 to be applied.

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
create or replace function pg_temp.invite(p_by uuid, p_biz uuid, p_name text, p_email text, p_role text, p_perms text[], p_svcs uuid[], p_prof boolean default true) returns text language sql as
$$ select pg_temp.run_as(p_by, format('select public.invite_staff_member(%L,%L,%L,%L,%L,%L::text[],%L::uuid[],%L)::text', p_biz, p_name, p_email, '+639171234567', p_role, p_perms, p_svcs, p_prof)) $$;
create or replace function pg_temp.accept(p_uid uuid, p_inv text, p_email text) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select public.accept_invitation(%L)::text', p_inv), p_email) $$;
create or replace function pg_temp.cnt(p_uid uuid, p_sql text) returns text language sql as $$ select pg_temp.run_as(p_uid, 'select count(*)::text from ' || p_sql) $$;

do $test$
declare
  O  uuid := '00000000-0000-4000-8000-0000000000a1';  -- owner of business A
  MG uuid := '00000000-0000-4000-8000-0000000000a2';  -- manager of A
  S1 uuid := '00000000-0000-4000-8000-0000000000a3';  -- staff (new account) at A
  S2 uuid := '00000000-0000-4000-8000-0000000000a4';  -- staff at A
  CX uuid := '00000000-0000-4000-8000-0000000000a5';  -- existing CUSTOMER who becomes staff
  CU uuid := '00000000-0000-4000-8000-0000000000a6';  -- customer
  O2 uuid := '00000000-0000-4000-8000-0000000000b1';  -- owner of business B
  S3 uuid := '00000000-0000-4000-8000-0000000000a7';  -- staff at A AND manager at B
  A uuid; B uuid; cut uuid; colour uuid; facial uuid; st1 uuid; st2 uuid; stx uuid; st3a uuid; st3b uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  d2 date := (now() at time zone 'Asia/Manila')::date + 5;
  i1 text; i2 text; i3 text; i4 text; i5 text; i6 text; r text; j jsonb; n bigint; v text;
  ap1 uuid; ap2 uuid; ap3 uuid; ap_hist uuid; ap_now uuid; ap_b1 uuid; ap_b2 uuid; ap_cx uuid; req uuid; to_id uuid; res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role)
  select x.id, x.e, 'authenticated', 'authenticated' from (values
    (O,'o@hygieia-test.invalid'),(MG,'mg@hygieia-test.invalid'),(S1,'s1@hygieia-test.invalid'),(S2,'s2@hygieia-test.invalid'),
    (CX,'cx@hygieia-test.invalid'),(CU,'cu@hygieia-test.invalid'),(O2,'o2@hygieia-test.invalid'),(S3,'s3@hygieia-test.invalid')) as x(id, e);
  update public.profiles set phone = '+639170000001', full_name = 'Carla Customer' where id = CU;

  insert into public.businesses (slug, name, is_published, created_by) values ('ms-a','Salon A', true, O) returning id into A;
  insert into public.business_members (business_id, user_id, role) values (A, O, 'owner');
  insert into public.subscriptions (business_id, plan_id, status) select A, id, 'active'::public.subscription_status from public.plans where code = 'professional';
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select A, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (A,'Cut',50000,60) returning id into cut;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (A,'Colour',90000,60) returning id into colour;
  insert into public.businesses (slug, name, is_published, created_by) values ('ms-b','Studio B', true, O2) returning id into B;
  insert into public.business_members (business_id, user_id, role) values (B, O2, 'owner');
  insert into public.subscriptions (business_id, plan_id, status) select B, id, 'active'::public.subscription_status from public.plans where code = 'professional';
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select B, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (B,'Facial',60000,60) returning id into facial;

  -- an existing customer account that already has a booking (before any staff exist)
  j := pg_temp.book(CX, A, cut, null, pg_temp.at_(d1,'16:00'), 'key-cx-0001'); ap_cx := (j->>'appointment_id')::uuid;

  -- ═══ 1. Owner invites staff ═══
  i1 := pg_temp.invite(O, A, 'Ana Reyes', 's1@hygieia-test.invalid', 'staff', array['view_customer_contact'], array[cut]);
  res := res || pg_temp.line('1. owner invites a new staff member', i1 !~ '^ERR', i1);
  res := res || pg_temp.line('   invitation records name, role and permissions', exists (select 1 from public.business_invitations where id = i1::uuid and invitee_name = 'Ana Reyes' and role = 'staff' and 'view_customer_contact' = any(permissions) and status = 'pending'));
  res := res || pg_temp.line('   a professional profile is prepared but not bookable until accepted', exists (select 1 from public.staff_members where business_id = A and display_name = 'Ana Reyes' and not is_active and user_id is null));
  res := res || pg_temp.line('   assigned services are recorded', exists (select 1 from public.service_staff ss join public.staff_members m on m.id = ss.staff_id where m.display_name = 'Ana Reyes' and ss.service_id = cut));
  res := res || pg_temp.line('   owner cannot grant billing/ownership permissions', pg_temp.run_as(O, format($q$select public.invite_staff_member(%L,'X','x@hygieia-test.invalid','+639171234567','staff',array['manage_billing'],'{}',true)::text$q$, A)) ~ 'Invalid or ungrantable', '');
  res := res || pg_temp.line('   invalid mobile number is rejected', pg_temp.run_as(O, format($q$select public.invite_staff_member(%L,'X','y@hygieia-test.invalid','0917','staff','{}','{}',true)::text$q$, A)) ~ 'mobile', '');
  res := res || pg_temp.line('   duplicate pending invitation is rejected', pg_temp.invite(O, A, 'Ana Again', 's1@hygieia-test.invalid', 'staff', '{}', '{}') ~ 'pending invitation', '');

  -- ═══ 2. Staff accepts ═══
  res := res || pg_temp.line('   invitation to an existing account creates a notification', exists (select 1 from public.notifications where user_id = S1 and type = 'staff_invitation' and business_id = A));
  r := pg_temp.accept(CU, i1, 'cu@hygieia-test.invalid');
  res := res || pg_temp.line('   someone else cannot accept it (email mismatch)', r ~ 'different email', r);
  r := pg_temp.accept(S1, i1, 's1@hygieia-test.invalid');
  res := res || pg_temp.line('2. staff member accepts and joins the business', r !~ '^ERR' and exists (select 1 from public.business_members where business_id = A and user_id = S1 and role = 'staff'), r);
  select id into st1 from public.staff_members where business_id = A and user_id = S1;
  res := res || pg_temp.line('   their professional profile becomes active and linked to THEIR account', st1 is not null and (select is_active from public.staff_members where id = st1));
  res := res || pg_temp.line('   accepting twice is refused', pg_temp.accept(S1, i1, 's1@hygieia-test.invalid') ~ '^ERR');

  -- ═══ 3. Existing customer becomes staff ═══
  i2 := pg_temp.invite(O, A, 'Carlo X', 'cx@hygieia-test.invalid', 'staff', '{}', array[cut]);
  r := pg_temp.accept(CX, i2, 'cx@hygieia-test.invalid');
  res := res || pg_temp.line('3. an existing customer account becomes staff (no shared login)', r !~ '^ERR' and exists (select 1 from public.business_members where business_id = A and user_id = CX and role = 'staff'), r);
  res := res || pg_temp.line('   and is still a customer with their own bookings', pg_temp.cnt(CX, format('public.appointments where customer_user_id = %L', CX)) = '1');
  select id into stx from public.staff_members where business_id = A and user_id = CX;

  i3 := pg_temp.invite(O, A, 'Bea Santos', 's2@hygieia-test.invalid', 'staff', '{}', array[cut, colour]);  perform pg_temp.accept(S2, i3, 's2@hygieia-test.invalid');
  select id into st2 from public.staff_members where business_id = A and user_id = S2;

  -- ═══ 4. Dashboard data ═══
  r := pg_temp.run_as(S1, $q$select (select role::text || ':' || (staff_id is not null)::text from public.my_workspaces() limit 1)$q$);
  res := res || pg_temp.line('4. staff member''s workspace list identifies the Staff experience', r = 'staff:true', r);
  r := pg_temp.run_as(S1, $q$select array_to_string((select permissions from public.my_workspaces() limit 1), ',')$q$);
  res := res || pg_temp.line('   with default + granted permissions only', r ~ 'mark_appointments' and r ~ 'view_customer_contact' and r !~ 'manage_billing|view_financials|manage_staff', r);
  r := pg_temp.run_as(O, $q$select array_to_string((select permissions from public.my_workspaces() limit 1), ',')$q$);
  res := res || pg_temp.line('   owner has full permissions including billing', r ~ 'manage_billing' and r ~ 'view_financials', r);

  -- ═══ 7. Manager ═══
  i4 := pg_temp.invite(O, A, 'Mia Manager', 'mg@hygieia-test.invalid', 'manager', '{}', '{}', false); perform pg_temp.accept(MG, i4, 'mg@hygieia-test.invalid');
  res := res || pg_temp.line('   only the owner can invite managers', pg_temp.invite(MG, A, 'Z', 'z@hygieia-test.invalid', 'manager', '{}', '{}') ~ 'Only the business owner', '');
  res := res || pg_temp.line('   a manager without staff-management rights cannot invite staff', pg_temp.invite(MG, A, 'Z', 'z@hygieia-test.invalid', 'staff', '{}', '{}') ~ 'not allowed', '');

  -- ═══ 5/12/13. Bookings: specific professional, Any Available, qualifications ═══
  update public.booking_settings set require_service_assignment = true where business_id = A;
  insert into public.service_staff (service_id, staff_id) values (cut, stx) on conflict do nothing;
  j := pg_temp.book(CU, A, cut, st1, pg_temp.at_(d1,'10:00'), 'key-cu-0001'); ap1 := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('12. customer books a particular professional', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid = st1, j::text);
  res := res || pg_temp.line('14. that professional is notified of the new booking', exists (select 1 from public.notifications where user_id = S1 and type = 'booking_new' and appointment_id = ap1 and business_id = A));
  res := res || pg_temp.line('   the other professional is NOT notified', not exists (select 1 from public.notifications where user_id = S2 and appointment_id = ap1));
  j := pg_temp.book(CU, A, colour, null, pg_temp.at_(d1,'11:00'), 'key-cu-0002'); ap2 := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('13. "Any available" assigns only a professional qualified for the service (Colour → Bea)', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid = st2, j::text);
  res := res || pg_temp.line('   an unqualified professional is never assigned', pg_temp.book(CU, A, colour, st1, pg_temp.at_(d1,'12:00'), 'key-cu-0003')->>'reason' = 'staff_not_eligible');
  j := pg_temp.book(CU, A, cut, null, pg_temp.at_(d1,'10:00'), 'key-cu-0004');
  res := res || pg_temp.line('   "Any" skips a busy professional and picks a free qualified one', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid <> st1, j::text);

  r := pg_temp.cnt(S1, format('public.appointments where business_id = %L', A));
  res := res || pg_temp.line('5. staff member sees only their own appointments', r = '1', r);
  r := pg_temp.cnt(S2, format('public.appointments where business_id = %L', A));
  res := res || pg_temp.line('   another staff member sees only theirs', r = '1', r);
  r := pg_temp.cnt(MG, format('public.appointments where business_id = %L', A));
  res := res || pg_temp.line('7. a manager sees every appointment', r::int >= 4, r);
  r := pg_temp.cnt(S1, format('public.appointments where staff_id <> %L', st1));
  res := res || pg_temp.line('   staff cannot read colleagues'' appointments', r = '0', r);

  -- ═══ 6. Staff cannot reach billing / revenue / ownership ═══
  res := res || pg_temp.line('6. staff cannot read the subscription', pg_temp.cnt(S1, format('public.subscriptions where business_id = %L', A)) = '0');
  res := res || pg_temp.line('   a manager cannot read billing either (owner only)', pg_temp.cnt(MG, format('public.subscriptions where business_id = %L', A)) = '0');
  res := res || pg_temp.line('   the owner can', pg_temp.cnt(O, format('public.subscriptions where business_id = %L', A)) = '1');
  res := res || pg_temp.line('   staff cannot read payments', pg_temp.cnt(S1, 'public.payments') = '0');
  res := res || pg_temp.line('   staff cannot call the financial report', pg_temp.run_as(S1, format($q$select public.business_financials(%L, now() - interval '30 days', now() + interval '30 days')::text$q$, A)) ~ 'forbidden');
  res := res || pg_temp.line('   a manager cannot either unless granted', pg_temp.run_as(MG, format($q$select public.business_financials(%L, now() - interval '30 days', now() + interval '30 days')::text$q$, A)) ~ 'forbidden');
  res := res || pg_temp.line('   staff cannot change booking rules', pg_temp.run_as(S1, format($q$update public.booking_settings set bookings_paused = true where business_id = %L$q$, A)) = 'rows=0');
  res := res || pg_temp.line('   staff cannot edit services', pg_temp.run_as(S1, format($q$update public.services set price_minor = 1 where business_id = %L$q$, A)) = 'rows=0');
  res := res || pg_temp.line('   staff cannot read other staff''s invitations / team data', pg_temp.cnt(S1, 'public.business_invitations') = '0' and pg_temp.cnt(S1, format('public.business_members where business_id = %L', A)) = '1');

  -- customer contact visibility
  r := pg_temp.run_as(S1, format($q$select (select phone from public.get_appointment_customers(%L) where appointment_id = %L)$q$, A, ap1));
  res := res || pg_temp.line('   customer phone is shown only with the contact permission (granted to Ana)', r = '+639170000001', r);
  select id into ap3 from public.appointments where business_id = A and staff_id = st2 limit 1;
  r := pg_temp.run_as(S2, format($q$select coalesce((select phone from public.get_appointment_customers(%L) where appointment_id = %L), 'hidden')$q$, A, ap3));
  res := res || pg_temp.line('   and hidden from staff without it (Bea)', r = 'hidden', r);

  -- ═══ 8/11. Working hours change and availability ═══
  r := pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L) where slot_start = %L$q$, A, cut, d1, st1, pg_temp.at_(d1,'12:00')));
  res := res || pg_temp.line('   before: Ana is bookable at 12:00', r = '1', r);
  r := pg_temp.run_as(MG, format($q$insert into public.staff_schedules (staff_id, weekday, opens, closes, is_off) select %L, g, '13:00'::time, '17:00'::time, false from generate_series(0,6) g$q$, st1));
  res := res || pg_temp.line('7. a manager can manage staff schedules', r = 'rows=7', r);
  res := res || pg_temp.line('8. changing working hours notifies the staff member', exists (select 1 from public.notifications where user_id = S1 and type = 'schedule_changed' and business_id = A));
  r := pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L) where slot_start = %L$q$, A, cut, d1, st1, pg_temp.at_(d1,'12:00')));
  res := res || pg_temp.line('   after: the engine no longer offers 12:00 (outside her new 13:00–17:00)', r = '0', r);
  res := res || pg_temp.line('   booking outside the new hours is refused', pg_temp.book(CU, A, cut, st1, pg_temp.at_(d1,'12:00'), 'key-cu-0005')->>'reason' = 'outside_hours');
  res := res || pg_temp.line('   staff cannot edit their own working hours', pg_temp.run_as(S1, format($q$update public.staff_schedules set opens = '09:00' where staff_id = %L$q$, st1)) = 'rows=0');
  res := res || pg_temp.line('   staff can read their own schedule', pg_temp.cnt(S1, format('public.staff_schedules where staff_id = %L', st1)) = '7');
  res := res || pg_temp.line('   staff cannot read a colleague''s schedule', pg_temp.cnt(S2, format('public.staff_schedules where staff_id = %L', st1)) = '0');

  -- ═══ 9/10/11. Time off ═══
  r := pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L) where slot_start = %L$q$, A, cut, d2, st1, pg_temp.at_(d2,'14:00')));
  res := res || pg_temp.line('   before time off: Ana is bookable on the day', r = '1', r);
  r := pg_temp.run_as(S1, format($q$select public.request_time_off(%L,%L,%L,'Family event')::text$q$, A, pg_temp.at_(d2,'00:00'), pg_temp.at_(d2 + 1,'00:00')));
  res := res || pg_temp.line('9. staff member requests time off', r !~ '^ERR', r);
  to_id := r::uuid;
  res := res || pg_temp.line('   approvers are notified', exists (select 1 from public.notifications where user_id = O and type = 'time_off_requested' and business_id = A) and exists (select 1 from public.notifications where user_id = MG and type = 'time_off_requested'));
  res := res || pg_temp.line('   pending time off does not yet change availability', pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L)$q$, A, cut, d2, st1)) <> '0');
  res := res || pg_temp.line('   staff cannot approve their own request', pg_temp.run_as(S1, format($q$select public.review_time_off(%L,true)::text$q$, to_id)) ~ 'forbidden');
  res := res || pg_temp.line('   a colleague cannot see the request', pg_temp.cnt(S2, 'public.staff_time_off_requests') = '0');
  r := pg_temp.run_as(O, format($q$select public.review_time_off(%L,true,'Enjoy')::text$q$, to_id));
  res := res || pg_temp.line('10. owner approves time off', r ~ '"status": "approved"', r);
  res := res || pg_temp.line('   the staff member is notified', exists (select 1 from public.notifications where user_id = S1 and type = 'time_off_approved' and business_id = A));
  res := res || pg_temp.line('11. approved time off removes every slot that day', pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L)$q$, A, cut, d2, st1)) = '0');
  res := res || pg_temp.line('   and a booking attempt is refused', pg_temp.book(CU, A, cut, st1, pg_temp.at_(d2,'14:00'), 'key-cu-0006')->>'reason' = 'blocked');
  j := pg_temp.book(CU, A, cut, null, pg_temp.at_(d2,'14:00'), 'key-cu-0007');
  res := res || pg_temp.line('   "Any available" simply picks someone who is working', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid <> st1, j::text);
  r := pg_temp.run_as(MG, format($q$select public.cancel_time_off(%L)::text$q$, to_id));
  res := res || pg_temp.line('   nobody but the requester can cancel it', r ~ 'forbidden', r);
  perform pg_temp.run_as(S1, format($q$select public.cancel_time_off(%L)::text$q$, to_id));
  res := res || pg_temp.line('   cancelling time off restores availability', pg_temp.run_as(CU, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L)$q$, A, cut, d2, st1)) <> '0');
  j := pg_temp.j(pg_temp.run_as(S1, format($q$select public.request_time_off(%L,%L,%L,'Sick')::text$q$, A, pg_temp.at_(d2,'00:00'), pg_temp.at_(d2 + 1,'00:00'))));
  to_id := (select id from public.staff_time_off_requests where staff_id = st1 and status = 'pending' limit 1);
  r := pg_temp.run_as(MG, format($q$select public.review_time_off(%L,false,'Need cover')::text$q$, to_id));
  res := res || pg_temp.line('   a manager can reject a request, and the staff member is told', r ~ '"status": "rejected"' and exists (select 1 from public.notifications where user_id = S1 and type = 'time_off_rejected'), r);

  -- ═══ staff appointment actions ═══
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (A, cut, CU, now() + interval '20 minutes', now() + interval '80 minutes', st1, now() + interval '20 minutes', now() + interval '80 minutes', 'HYG-NOW001', 'confirmed', st1, 50000) returning id into ap_now;
  r := pg_temp.run_as(S1, format($q$select public.mark_appointment(%L,'arrived')::text$q$, ap_now));
  res := res || pg_temp.line('   staff marks their customer as arrived', r !~ '^ERR' and (select arrived_at is not null from public.appointments where id = ap_now), r);
  perform pg_temp.run_as(S1, format($q$select public.mark_appointment(%L,'in_progress')::text$q$, ap_now));
  res := res || pg_temp.line('   marks it in progress', (select started_at is not null from public.appointments where id = ap_now));
  res := res || pg_temp.line('   staff cannot update a colleague''s appointment', pg_temp.run_as(S2, format($q$select public.mark_appointment(%L,'completed')::text$q$, ap_now)) ~ 'forbidden');
  res := res || pg_temp.line('   staff cannot cancel bookings by default', pg_temp.run_as(S1, format($q$select public.cancel_booking(%L)::text$q$, ap_now)) ~ 'forbidden');
  res := res || pg_temp.line('   staff cannot delete bookings', pg_temp.run_as(S1, format($q$delete from public.appointments where id = %L$q$, ap_now)) = 'rows=0');
  r := pg_temp.run_as(S1, format($q$select public.add_internal_note(%L,'Prefers a quiet chair')::text$q$, ap_now));
  res := res || pg_temp.line('   staff adds an internal note on their own appointment', r !~ '^ERR', r);
  res := res || pg_temp.line('   customers never see internal notes', pg_temp.cnt(CU, 'public.appointment_internal_notes') = '0');
  res := res || pg_temp.line('   but cannot note a colleague''s appointment', pg_temp.run_as(S2, format($q$select public.add_internal_note(%L,'x')::text$q$, ap_now)) ~ 'forbidden');
  r := pg_temp.run_as(S1, format($q$select public.request_appointment_change(%L,'reschedule','Running late today')::text$q$, ap_now));
  res := res || pg_temp.line('   staff can request an appointment change; managers are notified', r !~ '^ERR' and exists (select 1 from public.notifications where user_id = MG and type = 'change_request'), r);
  perform pg_temp.run_as(S1, format($q$select public.mark_appointment(%L,'completed')::text$q$, ap_now));
  res := res || pg_temp.line('   staff marks it completed', (select status::text from public.appointments where id = ap_now) = 'completed');
  -- owner explicitly grants cancellation to staff
  r := pg_temp.run_as(O, format($q$select public.set_member_access(%L,%L,'staff',array['view_customer_contact','cancel_bookings'])::text$q$, A, S1));
  res := res || pg_temp.line('   owner can grant an extra permission', r !~ '^ERR', r);
  r := pg_temp.run_as(S1, format($q$select public.cancel_booking(%L)::text$q$, ap1));
  res := res || pg_temp.line('   and only then may staff cancel', r ~ 'cancelled_by_business', r);

  -- ═══ privilege escalation attempts ═══
  res := res || pg_temp.line('   staff cannot grant themselves permissions', pg_temp.run_as(S2, format($q$select public.set_member_access(%L,%L,'staff',array['view_financials'])::text$q$, A, S2)) ~ 'cannot change your own', '');
  res := res || pg_temp.line('   staff cannot change a colleague''s access', pg_temp.run_as(S2, format($q$select public.set_member_access(%L,%L,'staff',array['manage_staff'])::text$q$, A, S1)) ~ 'forbidden');
  res := res || pg_temp.line('   staff cannot rewrite memberships directly', pg_temp.run_as(S2, format($q$update public.business_members set role = 'owner' where user_id = %L$q$, S2)) = 'rows=0');
  res := res || pg_temp.line('   staff cannot insert memberships directly', pg_temp.run_as(S2, format($q$insert into public.business_members (business_id, user_id, role) values (%L,%L,'manager')$q$, B, S2)) ~ '^ERR');
  res := res || pg_temp.line('   nobody can create a second owner', pg_temp.run_as(O, format($q$select public.set_member_access(%L,%L,'owner','{}')::text$q$, A, S2)) ~ 'Ownership');
  res := res || pg_temp.line('   a manager cannot manage other managers or staff without the right', pg_temp.run_as(MG, format($q$select public.set_member_access(%L,%L,'staff','{}')::text$q$, A, S2)) ~ 'forbidden');
  perform pg_temp.run_as(O, format($q$select public.set_member_access(%L,%L,'manager',array['manage_staff'])::text$q$, A, MG));
  res := res || pg_temp.line('   a manager granted staff-management can invite staff', pg_temp.invite(MG, A, 'Zed', 'zed@hygieia-test.invalid', 'staff', '{}', '{}') !~ '^ERR');
  res := res || pg_temp.line('   but cannot grant permissions they do not hold (financials)', pg_temp.invite(MG, A, 'Yan', 'yan@hygieia-test.invalid', 'staff', array['view_financials'], '{}') ~ 'do not hold');
  res := res || pg_temp.line('   owner can still never be removed', pg_temp.run_as(O, format($q$select public.remove_member_access(%L,%L)::text$q$, A, O)) ~ 'yourself|cannot be removed');
  perform pg_temp.run_as(MG, format($q$select public.revoke_invitation(i.id)::text from public.business_invitations i where i.email = 'zed@hygieia-test.invalid'$q$));

  -- announcements & reminders
  r := pg_temp.run_as(O, format($q$select public.post_announcement(%L,'Team meeting','Friday 9am')::text$q$, A));
  res := res || pg_temp.line('   owner posts an announcement to the team', r::int >= 3 and exists (select 1 from public.notifications where user_id = S2 and type = 'announcement' and business_id = A), r);
  res := res || pg_temp.line('   staff cannot post announcements', pg_temp.run_as(S2, format($q$select public.post_announcement(%L,'x','y')::text$q$, A)) ~ 'forbidden');
  r := pg_temp.run_as(null, $q$select public.send_appointment_reminders(24*10)::text$q$, null, 'service_role');
  res := res || pg_temp.line('   appointment reminders reach both customer and professional (scheduler job)', r::int >= 1 and exists (select 1 from public.notifications where type = 'booking_reminder' and user_id = S2), r);

  -- ═══ 14. notification scoping ═══
  res := res || pg_temp.line('14. staff only ever receive their own notifications', pg_temp.cnt(S2, format('public.notifications where user_id <> %L', S2)) = '0');
  res := res || pg_temp.line('   every staff notification is tagged with its business', not exists (select 1 from public.notifications where user_id in (S1, S2) and business_id is null));

  -- ═══ 15. Removal preserves history ═══
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (A, cut, CU, now() - interval '3 days', now() - interval '3 days' + interval '1 hour', st1, now() - interval '3 days', now() - interval '3 days' + interval '1 hour', 'HYG-HIST01', 'completed', st1, 50000) returning id into ap_hist;
  j := pg_temp.book(CU, A, cut, st1, pg_temp.at_(d1,'15:00'), 'key-cu-0008'); ap3 := (j->>'appointment_id')::uuid;       -- a future booking for Ana
  select count(*) into n from public.appointments where staff_id = st1;
  r := pg_temp.run_as(O, format($q$select public.remove_member_access(%L,%L)::text$q$, A, S1));
  res := res || pg_temp.line('15. removing a professional with upcoming bookings requires reassigning them', r ~ 'upcoming appointments', r);
  r := pg_temp.run_as(O, format($q$select public.remove_member_access(%L,%L,%L)::text$q$, A, S1, st2));
  res := res || pg_temp.line('   removal with a replacement succeeds and moves the bookings', r ~ '"ok": true', r);
  res := res || pg_temp.line('   upcoming booking now belongs to the colleague', (select staff_id from public.appointments where id = ap3) = st2);
  res := res || pg_temp.line('   historical appointments keep their original professional', (select staff_id from public.appointments where id = ap_hist) = st1 and (select status::text from public.appointments where id = ap_hist) = 'completed');
  res := res || pg_temp.line('   the professional profile is kept (deactivated), not deleted', exists (select 1 from public.staff_members where id = st1 and not is_active and removed_at is not null));
  res := res || pg_temp.line('   no appointment rows were deleted', (select count(*) from public.appointments where id in (ap_hist, ap1, ap_now)) = 3);
  res := res || pg_temp.line('   their access is revoked immediately', pg_temp.cnt(S1, format('public.appointments where business_id = %L', A)) = '0' and pg_temp.run_as(S1, $q$select count(*)::text from public.my_workspaces()$q$) = '0');
  res := res || pg_temp.line('   removed staff are no longer bookable', pg_temp.book(CU, A, cut, st1, pg_temp.at_(d1,'16:00'), 'key-cu-0009')->>'reason' = 'staff_not_eligible');
  res := res || pg_temp.line('   the account itself survives (can still be a customer)', exists (select 1 from auth.users where id = S1) and pg_temp.cnt(S1, format('public.appointments where customer_user_id = %L', S1)) = '0');
  res := res || pg_temp.line('   the owner still sees the historical record', pg_temp.cnt(O, format('public.appointments where id = %L', ap_hist)) = '1');
  res := res || pg_temp.line('   removed staff were notified', exists (select 1 from public.notifications where user_id = S1 and type = 'access_removed'));

  -- ═══ 16. One person, two businesses, no leakage ═══
  i5 := pg_temp.invite(O, A, 'Sam Tech', 's3@hygieia-test.invalid', 'staff', '{}', array[cut]); perform pg_temp.accept(S3, i5, 's3@hygieia-test.invalid');
  i6 := pg_temp.run_as(O2, format($q$select public.invite_staff_member(%L,'Sam Tech','s3@hygieia-test.invalid','+639171234567','manager','{}',array[%L]::uuid[],true)::text$q$, B, facial));
  r := pg_temp.accept(S3, i6, 's3@hygieia-test.invalid');
  res := res || pg_temp.line('16. one account works at two businesses (staff at A, manager at B)', r !~ '^ERR' and (select count(*) from public.business_members where user_id = S3) = 2, r);
  select id into st3a from public.staff_members where business_id = A and user_id = S3;
  select id into st3b from public.staff_members where business_id = B and user_id = S3;
  res := res || pg_temp.line('   each business has its own professional profile for them', st3a is not null and st3b is not null and st3a <> st3b);
  r := pg_temp.run_as(S3, $q$select string_agg(business_id::text || ':' || role::text, ',' order by role::text) from public.my_workspaces()$q$);
  res := res || pg_temp.line('   the app can show both workspaces with different roles', r ~ 'manager' and r ~ 'staff', r);
  res := res || pg_temp.line('   permissions differ per business', pg_temp.run_as(S3, format($q$select public.has_perm(%L,'view_all_appointments')::text$q$, A)) = 'false' and pg_temp.run_as(S3, format($q$select public.has_perm(%L,'view_all_appointments')::text$q$, B)) = 'true');
  j := pg_temp.book(CU, A, cut, st3a, pg_temp.at_(d1,'13:00'), 'key-cu-0010'); ap_b1 := (j->>'appointment_id')::uuid;
  j := pg_temp.book(CU, B, facial, st3b, pg_temp.at_(d1,'13:00'), 'key-cu-0011'); ap_b2 := (j->>'appointment_id')::uuid;      -- same time: different businesses never collide
  res := res || pg_temp.line('   the same time can be booked at both (separate calendars)', ap_b1 is not null and ap_b2 is not null and (j->>'status') = 'confirmed', j::text);
  res := res || pg_temp.line('   at A they see only their own bookings', pg_temp.cnt(S3, format('public.appointments where business_id = %L', A)) = '1');
  res := res || pg_temp.line('   at B (manager) they see that business''s bookings', pg_temp.cnt(S3, format('public.appointments where business_id = %L', B)) = '1');
  res := res || pg_temp.line('   business A''s owner cannot see business B''s appointments', pg_temp.cnt(O, format('public.appointments where business_id = %L', B)) = '0');
  res := res || pg_temp.line('   business B''s owner cannot see business A''s appointments', pg_temp.cnt(O2, format('public.appointments where business_id = %L', A)) = '0');
  res := res || pg_temp.line('   B''s owner cannot see A''s team, time off or invitations', pg_temp.cnt(O2, format('public.business_members where business_id = %L', A)) = '0' and pg_temp.cnt(O2, format('public.business_invitations where business_id = %L', A)) = '0'
        and pg_temp.cnt(O2, format('public.staff_time_off_requests where business_id = %L', A)) = '0');
  res := res || pg_temp.line('   A''s owner cannot change anyone''s access at B', pg_temp.run_as(O, format($q$select public.set_member_access(%L,%L,'staff','{}')::text$q$, B, S3)) ~ 'forbidden|Only the owner');
  res := res || pg_temp.line('   time-off at A is invisible at B', pg_temp.cnt(O2, 'public.staff_time_off_requests') = '0');
  res := res || pg_temp.line('   the CUSTOMER sees both of their bookings, and only theirs', pg_temp.cnt(CU, format('public.appointments where customer_user_id = %L', CU))::int >= 2);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), (select count(*) from unnest(res) x where x like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
