-- HYGIEIA — instant booking, availability, payments, cancellation & rescheduling tests.
-- One transaction that ALWAYS rolls back (it ends by raising an exception containing the report).
-- Paste into the Supabase SQL editor and Run. Expect "ERROR: RESULTS (N checks, 0 failures)" followed by PASS lines.
-- NOTE: a single transaction cannot reproduce two truly parallel sessions. The race-safety here is proven by
-- (a) the sequential "second customer gets conflict" checks and (b) the PostgreSQL exclusion constraint being hit directly.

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

do $test$
declare
  O  uuid := '00000000-0000-4000-8000-0000000000b0';  -- business owner
  C1 uuid := '00000000-0000-4000-8000-0000000000c1';
  C2 uuid := '00000000-0000-4000-8000-0000000000c2';
  S1 uuid := '00000000-0000-4000-8000-0000000000d1';  -- staff user linked to M1
  biz uuid; biz2 uuid; biz3 uuid; svcA uuid; svcB uuid; svc2A uuid; svc2B uuid; m1 uuid; m2 uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  d2 date := (now() at time zone 'Asia/Manila')::date + 5;
  d3 date := (now() at time zone 'Asia/Manila')::date + 8;
  j jsonb; j2 jsonb; r text; n bigint; v text; t timestamptz; appt1 uuid; appt2 uuid; appt3 uuid; pay uuid; res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role) values
    (O,'o@hygieia-test.invalid','authenticated','authenticated'), (C1,'c1@hygieia-test.invalid','authenticated','authenticated'),
    (C2,'c2@hygieia-test.invalid','authenticated','authenticated'), (S1,'s1@hygieia-test.invalid','authenticated','authenticated');

  -- ── fixtures: B1 = solo business (no staff) ──
  insert into public.businesses (slug, name, is_published, created_by) values ('t-solo','Solo Studio', true, O) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner');
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Cut',50000,60) returning id into svcA;
  res := res || pg_temp.line('booking_settings row is created for every business', exists (select 1 from public.booking_settings where business_id = biz));

  -- ═══ 1. No deposit → instantly confirmed ═══
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-c1-0001');
  appt1 := (j->>'appointment_id')::uuid;
  res := res || pg_temp.line('1. no-deposit booking is confirmed instantly', j->>'status' = 'confirmed' and (j->>'requires_payment')::boolean = false, j::text);
  res := res || pg_temp.line('   booking reference is generated (HYG-XXXXXX)', (j->>'reference') ~ '^HYG-[A-Z2-9]{6}$', j->>'reference');
  res := res || pg_temp.line('   customer receives "Your appointment is confirmed!"', exists (select 1 from public.notifications where user_id = C1 and type = 'booking_confirmed' and appointment_id = appt1));
  res := res || pg_temp.line('   business owner is notified', exists (select 1 from public.notifications where user_id = O and type = 'booking_new' and appointment_id = appt1));
  r := pg_temp.run_as(C1, format($q$select count(*)::text from public.appointments where id=%L$q$, appt1));
  res := res || pg_temp.line('   appears in the customer''s bookings', r = '1', r);
  r := pg_temp.run_as(O, format($q$select count(*)::text from public.appointments where id=%L$q$, appt1));
  res := res || pg_temp.line('   appears on the business calendar', r = '1', r);
  r := pg_temp.run_as(C2, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L) where slot_start=%L$q$, biz, svcA, d1, pg_temp.at_(d1,'10:00')));
  res := res || pg_temp.line('   the booked slot disappears from availability', r = '0', r);

  -- ═══ 4. Same slot, second customer ═══
  j2 := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-c2-0001');
  res := res || pg_temp.line('4. second customer cannot take the same slot', (j2->>'ok')::boolean = false and j2->>'reason' = 'conflict', j2::text);
  res := res || pg_temp.line('   alternative times are offered', jsonb_array_length(coalesce(j2->'alternatives','[]')) > 0, j2::text);
  res := res || pg_temp.line('   overlapping start (10:30) is also refused', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'10:30'), 'key-c2-0002')->>'reason' is not null, '');
  j2 := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-c1-0001');
  res := res || pg_temp.line('   retrying the same request is idempotent (no duplicate)', (j2->>'appointment_id')::uuid = appt1 and (select count(*) from public.appointments where customer_user_id = C1) = 1, j2::text);

  -- cleanup buffer (on its own date so the main scenario is unaffected)
  update public.booking_settings set default_buffer_after_minutes = 15 where business_id = biz;
  j2 := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d3,'10:00'), 'key-c1-buf1');
  res := res || pg_temp.line('   a booking made with a 15-minute cleanup buffer is confirmed', j2->>'status' = 'confirmed', j2::text);
  j2 := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d3,'11:00'), 'key-c2-0003');
  res := res || pg_temp.line('   the cleanup buffer after a booking blocks the next start (11:00)', j2->>'reason' = 'conflict', j2::text);
  j2 := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d3,'11:30'), 'key-c2-buf2');
  res := res || pg_temp.line('   the first start after the buffer is bookable (11:30)', j2->>'status' = 'confirmed', j2::text);
  update public.booking_settings set default_buffer_after_minutes = 0 where business_id = biz;
  j2 := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'11:00'), 'key-c2-0004');
  res := res || pg_temp.line('   back-to-back booking is fine without a buffer', j2->>'status' = 'confirmed', j2::text);
  appt2 := (j2->>'appointment_id')::uuid;

  -- ═══ 2. Deposit paid via verified payment event ═══
  update public.booking_settings set deposit_type = 'percentage', deposit_value = 30 where business_id = biz;
  j := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'14:00'), 'key-c2-0005');
  appt3 := (j->>'appointment_id')::uuid; pay := (j->>'payment_id')::uuid;
  res := res || pg_temp.line('2. deposit booking waits in Pending Payment (30% of ₱500 = ₱150)', j->>'status' = 'pending_payment' and (j->>'amount_due_minor')::int = 15000, j::text);
  res := res || pg_temp.line('   no confirmation is shown before payment', not exists (select 1 from public.notifications where user_id = C2 and type = 'booking_confirmed' and appointment_id = appt3));
  res := res || pg_temp.line('   the held slot blocks other customers', pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'14:00'), 'key-c1-0002')->>'reason' = 'conflict');
  res := res || pg_temp.line('   customers cannot mark their own payment as paid', pg_temp.run_as(C2, format($q$select public.apply_payment_event('paymongo','x','paid',%L,'r',15000,'gcash')::text$q$, pay)) ~ '^ERR', '');
  res := res || pg_temp.line('   customers cannot write to payments', pg_temp.run_as(C2, format($q$update public.payments set status='paid' where id=%L$q$, pay)) in ('rows=0') or pg_temp.run_as(C2, format($q$update public.payments set status='paid' where id=%L$q$, pay)) ~ '^ERR');
  r := pg_temp.pay('evt-paid-1', 'paid', pay, 15000);
  res := res || pg_temp.line('   verified payment event confirms the booking', r = 'confirmed', r);
  res := res || pg_temp.line('   status Confirmed, deposit recorded', (select status::text || paid_minor from public.appointments where id = appt3) = 'confirmed15000');
  res := res || pg_temp.line('   customer and business notified after payment', exists (select 1 from public.notifications where user_id = C2 and type = 'booking_confirmed' and appointment_id = appt3)
        and exists (select 1 from public.notifications where user_id = O and type = 'booking_new' and appointment_id = appt3));
  r := pg_temp.pay('evt-paid-1', 'paid', pay, 15000);
  res := res || pg_temp.line('   replayed webhook is ignored (no duplicate confirmation)', r = 'duplicate_event' and (select count(*) from public.notifications where user_id = C2 and type = 'booking_confirmed' and appointment_id = appt3) = 1, r);

  -- ═══ 3. Payment fails / is cancelled ═══
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'15:00'), 'key-c1-0003'); appt1 := (j->>'appointment_id')::uuid; pay := (j->>'payment_id')::uuid;
  r := pg_temp.pay('evt-wrong', 'paid', pay, 100);
  res := res || pg_temp.line('3. payment with the wrong amount never confirms', r = 'amount_mismatch' and (select status::text from public.appointments where id = appt1) = 'pending_payment', r);
  r := pg_temp.pay('evt-fail', 'failed', pay, null);
  res := res || pg_temp.line('   failed payment is recorded; customer may retry within the hold', r = 'failed' and (select payment_status from public.appointments where id = appt1) = 'failed'
        and (select status::text from public.appointments where id = appt1) = 'pending_payment', r);
  r := pg_temp.pay('evt-cancel', 'cancelled', pay, null);
  res := res || pg_temp.line('   cancelled/expired payment releases the slot', r = 'cancelled' and (select status::text from public.appointments where id = appt1) = 'expired', r);
  res := res || pg_temp.line('   released slot can be booked by someone else', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'15:00'), 'key-c2-0006')->>'status' = 'pending_payment');
  -- hold expiry
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'16:00'), 'key-c1-0004'); appt1 := (j->>'appointment_id')::uuid; pay := (j->>'payment_id')::uuid;
  update public.appointments set hold_expires_at = now() - interval '1 minute' where id = appt1;
  r := pg_temp.run_as(C2, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L) where slot_start=%L$q$, biz, svcA, d1, pg_temp.at_(d1,'16:00')));
  res := res || pg_temp.line('   an expired payment hold frees the slot automatically', r = '1', r);
  j2 := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'16:00'), 'key-c2-0007');
  res := res || pg_temp.line('   and another customer can take it', j2->>'status' = 'pending_payment', j2::text);
  r := pg_temp.pay('evt-late', 'paid', pay, 15000);
  res := res || pg_temp.line('   a late payment for a lost slot is refunded, not double-booked', r = 'refund_slot_taken' and (select payment_status from public.appointments where id = appt1) = 'refund_pending', r);
  update public.booking_settings set deposit_type = 'none', deposit_value = 0 where business_id = biz;

  -- ═══ 7. Customer cancels / policies ═══
  -- cancel the first C1 booking (no deposit)
  select id into appt1 from public.appointments where customer_user_id = C1 and starts_at = pg_temp.at_(d1,'10:00') and status = 'confirmed';
  r := pg_temp.run_as(C2, format($q$select public.cancel_booking(%L)::text$q$, appt1));
  res := res || pg_temp.line('7. a customer cannot cancel someone else''s booking', r ~ 'forbidden', r);
  r := pg_temp.run_as(C1, format($q$select public.cancel_booking(%L,'plans changed')::text$q$, appt1));
  res := res || pg_temp.line('   customer cancels their booking', r ~ 'cancelled_by_customer', r);
  r := pg_temp.run_as(C2, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L) where slot_start=%L$q$, biz, svcA, d1, pg_temp.at_(d1,'10:00')));
  res := res || pg_temp.line('   the freed slot becomes available again', r = '1', r);
  res := res || pg_temp.line('   business is notified of the cancellation', exists (select 1 from public.notifications where user_id = O and type = 'booking_cancelled' and appointment_id = appt1));

  -- early cancel of a paid deposit → refund; late cancel → forfeited; business cancel → always refunded
  update public.booking_settings set deposit_type = 'percentage', deposit_value = 30 where business_id = biz;
  r := pg_temp.run_as(C2, format($q$select public.cancel_booking(%L)::text$q$, appt3));   -- appt3 = C2's paid 14:00 booking, >24h away
  res := res || pg_temp.line('   early cancellation refunds the deposit per policy', r ~ '"refund_due_minor": 15000' and (select payment_status from public.appointments where id = appt3) = 'refund_pending', r);
  r := pg_temp.pay('evt-refund-1', 'refunded', (select id from public.payments where appointment_id = appt3), 15000);
  res := res || pg_temp.line('   provider refund confirmation sets status Refunded', r = 'refunded' and (select status::text from public.appointments where id = appt3) = 'refunded', r);

  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'17:00'), 'key-c1-0006'); appt1 := (j->>'appointment_id')::uuid; pay := (j->>'payment_id')::uuid;
  perform pg_temp.pay('evt-paid-2', 'paid', pay, 15000);
  update public.appointments set starts_at = now() + interval '2 hours', ends_at = now() + interval '3 hours', block_starts_at = now() + interval '2 hours', block_ends_at = now() + interval '3 hours' where id = appt1;
  r := pg_temp.run_as(C1, format($q$select public.cancel_booking(%L)::text$q$, appt1));
  res := res || pg_temp.line('   late cancellation forfeits the deposit (policy: no refund)', r ~ '"refund_due_minor": 0' and (select payment_status from public.appointments where id = appt1) = 'forfeited', r);

  j := pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'13:00'), 'key-c2-0008'); appt2 := (j->>'appointment_id')::uuid; pay := (j->>'payment_id')::uuid;
  perform pg_temp.pay('evt-paid-3', 'paid', pay, 15000);
  update public.appointments set starts_at = now() + interval '2 hours', ends_at = now() + interval '3 hours', block_starts_at = now() + interval '2 hours', block_ends_at = now() + interval '3 hours' where id = appt2;
  r := pg_temp.run_as(O, format($q$select public.cancel_booking(%L,'stylist unwell')::text$q$, appt2));
  res := res || pg_temp.line('   business cancellation always refunds the deposit in full', r ~ 'cancelled_by_business' and r ~ '"refund_due_minor": 15000', r);
  res := res || pg_temp.line('   customer is notified of the business cancellation', exists (select 1 from public.notifications where user_id = C2 and type = 'booking_cancelled' and appointment_id = appt2));
  update public.booking_settings set deposit_type = 'none', deposit_value = 0 where business_id = biz;

  -- ═══ 8. Reschedule ═══
  j := pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d1,'10:00'), 'key-c1-0007'); appt1 := (j->>'appointment_id')::uuid;
  v := j->>'reference';
  j2 := pg_temp.j(pg_temp.run_as(C1, format($q$select public.reschedule_booking(%L,%L)::text$q$, appt1, pg_temp.at_(d1,'12:00'))));
  res := res || pg_temp.line('8. customer reschedules to a free slot', j2->>'status' = 'confirmed' and (j2->>'starts_at')::timestamptz = pg_temp.at_(d1,'12:00'), j2::text);
  res := res || pg_temp.line('   same booking reference is kept', (select reference from public.appointments where id = appt1) = v and (select rescheduled_count from public.appointments where id = appt1) = 1);
  r := pg_temp.run_as(C2, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L) where slot_start=%L$q$, biz, svcA, d1, pg_temp.at_(d1,'10:00')));
  res := res || pg_temp.line('   old slot is freed, new slot is taken', r = '1' and pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'12:00'), 'key-c2-0009')->>'reason' = 'conflict', r);
  j2 := pg_temp.j(pg_temp.run_as(C1, format($q$select public.reschedule_booking(%L,%L)::text$q$, appt1, pg_temp.at_(d1,'11:00'))));   -- 11:00 is C2's booking
  res := res || pg_temp.line('   rescheduling onto a taken slot fails WITHOUT losing the original booking', (j2->>'ok')::boolean = false
        and (select starts_at from public.appointments where id = appt1) = pg_temp.at_(d1,'12:00') and (select status::text from public.appointments where id = appt1) = 'confirmed', j2::text);
  r := pg_temp.run_as(C2, format($q$select public.reschedule_booking(%L,%L)::text$q$, appt1, pg_temp.at_(d1,'15:00')));
  res := res || pg_temp.line('   a customer cannot reschedule someone else''s booking', r ~ 'forbidden', r);
  update public.appointments set starts_at = now() + interval '5 hours', ends_at = now() + interval '6 hours', block_starts_at = now() + interval '5 hours', block_ends_at = now() + interval '6 hours' where id = appt1;
  r := pg_temp.run_as(C1, format($q$select public.reschedule_booking(%L,%L)::text$q$, appt1, pg_temp.at_(d1,'15:00')));
  res := res || pg_temp.line('   rescheduling is refused inside the policy window', r ~ 'too close', r);
  update public.appointments set starts_at = pg_temp.at_(d1,'12:00'), ends_at = pg_temp.at_(d1,'13:00'), block_starts_at = pg_temp.at_(d1,'12:00'), block_ends_at = pg_temp.at_(d1,'13:00') where id = appt1;

  -- ═══ 6 / 9. Blocked dates, pause, limits ═══
  insert into public.blocked_dates (business_id, starts_at, ends_at, reason) values (biz, pg_temp.at_(d2,'00:00'), pg_temp.at_(d2 + 1,'00:00'), 'Holiday');
  res := res || pg_temp.line('6. blocked date shows no availability', pg_temp.run_as(C1, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L)$q$, biz, svcA, d2)) = '0');
  res := res || pg_temp.line('   and cannot be booked', pg_temp.book(C1, biz, svcA, null, pg_temp.at_(d2,'10:00'), 'key-c1-0008')->>'reason' = 'blocked');
  update public.booking_settings set bookings_paused = true where business_id = biz;
  res := res || pg_temp.line('9. paused business accepts no new bookings', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'09:00'), 'key-c2-0010')->>'reason' = 'bookings_paused');
  res := res || pg_temp.line('   and shows no availability', pg_temp.run_as(C2, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L)$q$, biz, svcA, d1)) = '0');
  update public.booking_settings set bookings_paused = false, instant_booking_enabled = false where business_id = biz;
  res := res || pg_temp.line('   instant booking can be switched off', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'09:00'), 'key-c2-0011')->>'reason' = 'instant_booking_disabled');
  update public.booking_settings set instant_booking_enabled = true where business_id = biz;
  res := res || pg_temp.line('   minimum notice is enforced', pg_temp.book(C2, biz, svcA, null, now() + interval '10 minutes', 'key-c2-0012')->>'reason' = 'too_soon');
  res := res || pg_temp.line('   maximum advance period is enforced', pg_temp.book(C2, biz, svcA, null, now() + interval '120 days', 'key-c2-0013')->>'reason' = 'too_far');
  res := res || pg_temp.line('   outside opening hours is refused', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'07:00'), 'key-c2-0014')->>'reason' = 'outside_hours');
  res := res || pg_temp.line('   times off the slot grid are refused', pg_temp.book(C2, biz, svcA, null, pg_temp.at_(d1,'09:10'), 'key-c2-0015')->>'reason' = 'not_aligned');

  -- ═══ 5 / 10. Staff with different schedules ═══
  insert into public.businesses (slug, name, is_published, created_by) values ('t-team','Team Salon', true, O) returning id into biz2;
  insert into public.business_members (business_id, user_id, role) values (biz2, O, 'owner'), (biz2, S1, 'staff');
  insert into public.subscriptions (business_id, plan_id, status) select biz2, id, 'active'::public.subscription_status from public.plans where code = 'professional';
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz2, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz2,'Colour',90000,60) returning id into svc2A;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz2,'Facial',60000,60) returning id into svc2B;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (biz2,'Ana',S1,1) returning id into m1;
  insert into public.staff_members (business_id, display_name, sort_order) values (biz2,'Ben',2) returning id into m2;
  insert into public.staff_schedules (staff_id, weekday, opens, closes, is_off) select m2, g, '13:00'::time, '17:00'::time, false from generate_series(0,6) g;           -- Ben works afternoons only
  insert into public.staff_breaks (staff_id, weekday, starts, ends) select m1, g, '12:00'::time, '13:00'::time from generate_series(0,6) g;                      -- Ana lunch break
  insert into public.service_staff values (svc2B, m2);                                                            -- only Ben does facials

  j := pg_temp.book(C1, biz2, svc2A, null, pg_temp.at_(d1,'10:00'), 'key-t-0001');
  res := res || pg_temp.line('10. "any professional" is assigned to whoever is working (Ana at 10:00)', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid = m1, j::text);
  res := res || pg_temp.line('5. a professional with an existing booking cannot be double-booked', pg_temp.book(C2, biz2, svc2A, m1, pg_temp.at_(d1,'10:00'), 'key-t-0002')->>'reason' = 'conflict');
  res := res || pg_temp.line('   partial overlap with an existing booking is refused', pg_temp.book(C2, biz2, svc2A, m1, pg_temp.at_(d1,'10:30'), 'key-t-0003')->>'reason' = 'conflict');
  res := res || pg_temp.line('   "any" at the same time finds nobody free', pg_temp.book(C2, biz2, svc2A, null, pg_temp.at_(d1,'10:00'), 'key-t-0004')->>'ok' = 'false');
  res := res || pg_temp.line('   staff schedule: Ben is outside his hours at 10:00', pg_temp.book(C2, biz2, svc2A, m2, pg_temp.at_(d1,'10:00'), 'key-t-0005')->>'reason' = 'outside_hours');
  j := pg_temp.book(C2, biz2, svc2A, m2, pg_temp.at_(d1,'14:00'), 'key-t-0006');
  res := res || pg_temp.line('   Ben can be booked inside his schedule', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid = m2, j::text);
  res := res || pg_temp.line('   staff break is respected', pg_temp.book(C2, biz2, svc2A, m1, pg_temp.at_(d1,'12:00'), 'key-t-0007')->>'reason' = 'break');
  res := res || pg_temp.line('   a service limited to one professional rejects others', pg_temp.book(C2, biz2, svc2B, m1, pg_temp.at_(d1,'15:00'), 'key-t-0008')->>'reason' = 'staff_not_eligible');
  j := pg_temp.book(C2, biz2, svc2B, null, pg_temp.at_(d1,'15:00'), 'key-t-0009');
  res := res || pg_temp.line('   "any" picks the only eligible professional (Ben)', j->>'status' = 'confirmed' and (j->>'staff_id')::uuid = m2, j::text);
  insert into public.blocked_dates (business_id, staff_id, starts_at, ends_at, reason) values (biz2, m1, pg_temp.at_(d2,'00:00'), pg_temp.at_(d2 + 1,'00:00'), 'Ana on leave');
  res := res || pg_temp.line('   individual time-off blocks only that professional', pg_temp.book(C1, biz2, svc2A, m1, pg_temp.at_(d2,'10:00'), 'key-t-0010')->>'reason' = 'blocked');
  r := pg_temp.run_as(S1, format($q$select count(*)::text from public.appointments where business_id=%L$q$, biz2));
  res := res || pg_temp.line('   a staff member sees only their own schedule', r = '1', r);
  r := pg_temp.run_as(O, format($q$select count(*)::text from public.appointments where business_id=%L$q$, biz2));
  res := res || pg_temp.line('   the owner sees every professional''s bookings', r = '3', r);
  r := pg_temp.run_as(C2, format($q$select count(*)::text from public.appointments where customer_user_id <> %L$q$, C2));
  res := res || pg_temp.line('   customers only ever see their own bookings', r = '0', r);

  -- ═══ database-level guarantees ═══
  begin
    insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status)
    values (biz2, svc2A, C1, pg_temp.at_(d1,'10:15'), pg_temp.at_(d1,'11:15'), m1, pg_temp.at_(d1,'10:15'), pg_temp.at_(d1,'11:15'), 'HYG-RAW001', 'confirmed');
    res := res || pg_temp.line('DB exclusion constraint rejects an overlapping insert even bypassing the API', false, 'insert succeeded');
  exception when exclusion_violation then
    res := res || pg_temp.line('DB exclusion constraint rejects an overlapping insert even bypassing the API', true);
  end;
  res := res || pg_temp.line('clients cannot insert appointments directly', pg_temp.run_as(C1, format($q$insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference) values (%L,%L,%L,now(),now(),%L,now(),now(),'HYG-HACK01')$q$, biz, svcA, C1, biz)) ~ '^ERR');
  res := res || pg_temp.line('clients cannot edit appointments directly', pg_temp.run_as(C1, format($q$update public.appointments set status='completed' where customer_user_id=%L$q$, C1)) = 'rows=0');
  res := res || pg_temp.line('non-owners cannot change booking policy', pg_temp.run_as(C1, format($q$update public.booking_settings set bookings_paused = true where business_id=%L$q$, biz)) = 'rows=0');
  res := res || pg_temp.line('owner can change booking policy', pg_temp.run_as(O, format($q$update public.booking_settings set min_notice_minutes = 120 where business_id=%L$q$, biz)) = 'rows=1');
  update public.booking_settings set min_notice_minutes = 60 where business_id = biz;
  res := res || pg_temp.line('slot listing requires sign-in', pg_temp.run_as(null, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L)$q$, biz, svcA, d1), null, 'anon') ~ '^ERR');

  -- outcomes
  select id into appt2 from public.appointments where business_id = biz2 and staff_id = m1 limit 1;
  res := res || pg_temp.line('owner cannot mark a future booking as completed', pg_temp.run_as(O, format($q$select public.set_booking_outcome(%L,'completed')::text$q$, appt2)) ~ 'not started');
  update public.appointments set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', block_starts_at = now() - interval '2 hours', block_ends_at = now() - interval '1 hour' where id = appt2;
  r := pg_temp.run_as(O, format($q$select public.set_booking_outcome(%L,'completed')::text$q$, appt2));
  res := res || pg_temp.line('owner can mark a past booking completed', r !~ '^ERR' and (select status::text from public.appointments where id = appt2) = 'completed', r);

  -- plan limits
  insert into public.businesses (slug, name, is_published, created_by) values ('t-free','Free Solo', true, O) returning id into biz3;
  insert into public.subscriptions (business_id, plan_id, status) select biz3, id, 'active'::public.subscription_status from public.plans where code = 'free';
  insert into public.staff_members (business_id, display_name) values (biz3, 'First');
  begin
    insert into public.staff_members (business_id, display_name) values (biz3, 'Second');
    res := res || pg_temp.line('staff count respects the plan entitlement (Free = 1)', false, 'second staff allowed');
  exception when others then
    res := res || pg_temp.line('staff count respects the plan entitlement (Free = 1)', sqlerrm ~ 'allows 1', sqlerrm);
  end;

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), (select count(*) from unnest(res) x where x like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
