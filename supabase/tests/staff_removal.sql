-- HYGIEIA — staff removal workflow tests. One transaction that ALWAYS rolls back; the report is the error message.
-- Paste into the Supabase SQL editor (new tab) and Run. Expect "ERROR: RESULTS (N checks, 0 failures)".
-- Requires migrations 0008–0011.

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
create or replace function pg_temp.pay(p_event text, p_payment uuid, p_amount int) returns text language sql as
$$ select pg_temp.run_as(null, format('select public.apply_payment_event(%L,%L,%L,%L,%L,%s,%L)::text', 'paymongo', p_event, 'paid', p_payment, 'cs_' || p_event, p_amount, 'gcash'), null, 'service_role') $$;
create or replace function pg_temp.remove(p_uid uuid, p_biz uuid, p_staff uuid, p_mode text, p_plan jsonb, p_reason text default null) returns text language sql as
$$ select pg_temp.run_as(p_uid, format('select public.remove_staff_member(%L,%L,%L,%L::jsonb,%L)::text', p_biz, p_staff, p_mode, p_plan::text, p_reason)) $$;
create or replace function pg_temp.cnt(p_uid uuid, p_sql text) returns text language sql as $$ select pg_temp.run_as(p_uid, 'select count(*)::text from ' || p_sql) $$;

do $test$
declare
  O  uuid := '00000000-0000-4000-8000-0000000000e0';  -- owner
  MG uuid := '00000000-0000-4000-8000-0000000000e1';  -- manager
  S1 uuid := '00000000-0000-4000-8000-0000000000e2';  -- Sarah (being removed); also owner of another business
  S2 uuid := '00000000-0000-4000-8000-0000000000e3';  -- Bea
  S3 uuid := '00000000-0000-4000-8000-0000000000e4';  -- Cara
  C1 uuid := '00000000-0000-4000-8000-0000000000e5';
  C2 uuid := '00000000-0000-4000-8000-0000000000e6';
  C3 uuid := '00000000-0000-4000-8000-0000000000e7';
  A uuid; B uuid; D uuid; cut uuid; colour uuid; nails uuid; st1 uuid; st2 uuid; st3 uuid; dan uuid; x30 uuid; sto uuid;
  d1 date := (now() at time zone 'Asia/Manila')::date + 3;
  d2 date := (now() at time zone 'Asia/Manila')::date + 4;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; a_prog uuid; a_hist uuid; conflict uuid; pay_id uuid;
  j jsonb; pv jsonb; r text; plan jsonb; n bigint; res text[] := '{}'; k int;
begin
  insert into auth.users (id, email, aud, role) select x.id, x.e, 'authenticated', 'authenticated' from (values
    (O,'o@hygieia-test.invalid'),(MG,'mg@hygieia-test.invalid'),(S1,'s1@hygieia-test.invalid'),(S2,'s2@hygieia-test.invalid'),(S3,'s3@hygieia-test.invalid'),
    (C1,'c1@hygieia-test.invalid'),(C2,'c2@hygieia-test.invalid'),(C3,'c3@hygieia-test.invalid')) as x(id, e);
  update public.profiles set full_name = 'Carla One' where id = C1;  update public.profiles set full_name = 'Carlos Two' where id = C2;  update public.profiles set full_name = 'Cathy Three' where id = C3;

  insert into public.businesses (slug, name, is_published, created_by) values ('t-rem','Salon', true, O) returning id into A;
  insert into public.business_members (business_id, user_id, role) values (A, O, 'owner'), (A, MG, 'manager'), (A, S1, 'staff'), (A, S2, 'staff'), (A, S3, 'staff');
  insert into public.subscriptions (business_id, plan_id, status) select A, id, 'active'::public.subscription_status from public.plans where code = 'professional';
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select A, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  update public.booking_settings set require_service_assignment = true where business_id = A;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (A,'Cut',50000,60) returning id into cut;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (A,'Colour',90000,60) returning id into colour;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (A,'Nails',50000,60) returning id into nails;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (A,'Sarah',S1,1) returning id into st1;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (A,'Bea',S2,2) returning id into st2;
  insert into public.staff_members (business_id, display_name, user_id, sort_order) values (A,'Cara',S3,3) returning id into st3;
  insert into public.service_staff values (cut, st1), (cut, st2), (cut, st3), (colour, st1), (colour, st2), (nails, st1);   -- nails: only Sarah; colour: Sarah+Bea

  -- Sarah also owns another business and works as staff at a third (must be untouched by the removal)
  insert into public.businesses (slug, name, is_published, created_by) values ('t-rem-b','Sarah Studio', true, S1) returning id into B;
  insert into public.business_members (business_id, user_id, role) values (B, S1, 'owner');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-rem-d','Other Salon', true, O) returning id into D;
  insert into public.business_members (business_id, user_id, role) values (D, O, 'owner'), (D, S1, 'staff');

  -- Sarah's upcoming appointments
  a1 := (pg_temp.book(C1, A, cut,    st1, pg_temp.at_(d1,'10:00'), 'rk-key-a1')->>'appointment_id')::uuid;
  a2 := (pg_temp.book(C2, A, colour, st1, pg_temp.at_(d1,'11:00'), 'rk-key-a2')->>'appointment_id')::uuid;
  a3 := (pg_temp.book(C3, A, nails,  st1, pg_temp.at_(d1,'12:00'), 'rk-key-a3')->>'appointment_id')::uuid;
  update public.booking_settings set deposit_type = 'percentage', deposit_value = 30 where business_id = A;
  j := pg_temp.book(C1, A, cut, st1, pg_temp.at_(d2,'10:00'), 'rk-key-a4'); a4 := (j->>'appointment_id')::uuid;                                  -- awaiting payment
  j := pg_temp.book(C2, A, cut, st1, pg_temp.at_(d2,'11:00'), 'rk-key-a5'); a5 := (j->>'appointment_id')::uuid; perform pg_temp.pay('rk-pay5', (j->>'payment_id')::uuid, 15000);
  j := pg_temp.book(C3, A, nails, st1, pg_temp.at_(d2,'12:00'), 'rk-key-a6'); a6 := (j->>'appointment_id')::uuid; perform pg_temp.pay('rk-pay6', (j->>'payment_id')::uuid, 15000);   -- deposit paid
  update public.booking_settings set deposit_type = 'none', deposit_value = 0 where business_id = A;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor, started_at, arrived_at)
    values (A, cut, C1, now() - interval '10 minutes', now() + interval '50 minutes', st1, now() - interval '10 minutes', now() + interval '50 minutes', 'HYG-PROG01', 'confirmed', st1, 50000, now() - interval '5 minutes', now() - interval '8 minutes') returning id into a_prog;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (A, cut, C1, now() - interval '4 days', now() - interval '4 days' + interval '1 hour', st1, now() - interval '4 days', now() - interval '4 days' + interval '1 hour', 'HYG-HIST01', 'completed', st1, 50000) returning id into a_hist;
  perform pg_temp.run_as(S1, format($q$select public.request_time_off(%L,%L,%L,'Trip')::text$q$, A, pg_temp.at_(d2 + 5,'00:00'), pg_temp.at_(d2 + 6,'00:00')));

  -- ═══ 1. Confirmation data ═══
  pv := pg_temp.j(pg_temp.run_as(O, format($q$select public.staff_removal_preview(%L,%L)::text$q$, A, st1)));
  res := res || pg_temp.line('1. preview shows the staff member and their services', pv#>>'{staff,name}' = 'Sarah' and jsonb_array_length(pv->'services') = 3, pv::text);
  res := res || pg_temp.line('   upcoming appointment count (incl. one in progress)', (pv#>>'{counts,upcoming}')::int = 7, pv#>>'{counts}');
  res := res || pg_temp.line('   next scheduled appointment is reported', (pv->>'next_appointment')::timestamptz = pg_temp.at_(d1,'10:00'), pv->>'next_appointment');
  res := res || pg_temp.line('   pending time-off request is reported', (pv->>'pending_time_off')::int = 1);
  res := res || pg_temp.line('   summary: 4 can be reassigned, 2 need cancellation/manual action, 1 is in progress', (pv#>>'{counts,reassignable}')::int = 4 and (pv#>>'{counts,needs_attention}')::int = 2 and (pv#>>'{counts,in_progress}')::int = 1, pv#>>'{counts}');
  select u into j from jsonb_array_elements(pv->'upcoming') u where u->>'reference' = (select reference from public.appointments where id = a2);
  res := res || pg_temp.line('   only qualified replacements are offered (Colour → Bea only)', jsonb_array_length(j->'candidates') = 1 and j#>>'{candidates,0,name}' = 'Bea', j::text);
  select u into j from jsonb_array_elements(pv->'upcoming') u where u->>'reference' = (select reference from public.appointments where id = a3);
  res := res || pg_temp.line('   "no other qualified employee" is detected (Nails → nobody)', jsonb_array_length(j->'candidates') = 0, j::text);
  select u into j from jsonb_array_elements(pv->'upcoming') u where (u->>'in_progress')::boolean;
  res := res || pg_temp.line('   an appointment in progress is flagged and not reassignable', j->>'reference' = 'HYG-PROG01' and jsonb_array_length(j->'candidates') = 0, j::text);
  select u into j from jsonb_array_elements(pv->'upcoming') u where u->>'status' = 'pending_payment';
  res := res || pg_temp.line('   an appointment awaiting payment is identified', j is not null and j->>'payment_status' = 'pending');
  res := res || pg_temp.line('   customers'' names are shown to the owner', exists (select 1 from jsonb_array_elements(pv->'upcoming') u where u->>'customer' = 'Carla One'));
  res := res || pg_temp.line('   the preview is refused for ordinary staff', pg_temp.run_as(S2, format($q$select public.staff_removal_preview(%L,%L)::text$q$, A, st1)) ~ 'forbidden');
  res := res || pg_temp.line('   a manager with booking rights can preview', pg_temp.run_as(MG, format($q$select public.staff_removal_preview(%L,%L)::text$q$, A, st1)) !~ '^ERR');

  -- ═══ guard rails ═══
  res := res || pg_temp.line('   staff cannot remove a colleague', pg_temp.remove(S2, A, st1, 'finalize', '[]') ~ 'forbidden');
  r := pg_temp.remove(O, A, st1, 'finalize', '[]');
  res := res || pg_temp.line('   removal is refused while appointments still lack a decision', r ~ 'UNRESOLVED', r);
  r := pg_temp.remove(O, A, st1, 'deactivate_keep', jsonb_build_array(jsonb_build_object('appointment_id', a_hist, 'action', 'cancel')));
  res := res || pg_temp.line('   completed history can never be modified by the workflow', r ~ 'PLAN_FAILED' and r ~ 'not_eligible' and (select status::text from public.appointments where id = a_hist) = 'completed', r);
  r := pg_temp.remove(O, A, st1, 'deactivate_keep', jsonb_build_array(jsonb_build_object('appointment_id', a_prog, 'action', 'cancel')));
  res := res || pg_temp.line('   an appointment in progress cannot be cancelled by the workflow', r ~ 'PLAN_FAILED', r);
  res := res || pg_temp.line('   only the owner may keep appointments temporarily', pg_temp.remove(MG, A, st1, 'deactivate_keep', '[]') ~ 'forbidden|Only the owner');

  -- ═══ atomicity: a replacement becomes unavailable mid-way ═══
  plan := jsonb_build_array(
    jsonb_build_object('appointment_id', a1, 'action', 'reassign', 'to_staff', st3),
    jsonb_build_object('appointment_id', a2, 'action', 'reassign', 'to_staff', st2),
    jsonb_build_object('appointment_id', a3, 'action', 'cancel'),
    jsonb_build_object('appointment_id', a4, 'action', 'reassign', 'to_staff', st2),
    jsonb_build_object('appointment_id', a5, 'action', 'reassign', 'to_staff', st3),
    jsonb_build_object('appointment_id', a6, 'action', 'cancel'));
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (A, cut, C1, pg_temp.at_(d1,'11:00'), pg_temp.at_(d1,'12:00'), st2, pg_temp.at_(d1,'11:00'), pg_temp.at_(d1,'12:00'), 'HYG-BUSY01', 'confirmed', st2, 50000) returning id into conflict;
  r := pg_temp.remove(O, A, st1, 'finalize', plan, 'Moved to another city');
  res := res || pg_temp.line('   a replacement that became unavailable aborts the whole removal', r ~ 'PLAN_FAILED', r);
  res := res || pg_temp.line('   NOTHING was changed (atomic): appointments, access and status intact',
    (select staff_id from public.appointments where id = a1) = st1 and (select status::text from public.appointments where id = a3) = 'confirmed'
    and exists (select 1 from public.business_members where business_id = A and user_id = S1) and (select is_active from public.staff_members where id = st1)
    and not exists (select 1 from public.staff_removal_audit where business_id = A));
  delete from public.appointments where id = conflict;

  -- ═══ A + B: reassign most, cancel the rest, one in progress stays ═══
  r := pg_temp.remove(O, A, st1, 'finalize', plan, 'Moved to another city');
  res := res || pg_temp.line('2. removal with reassign + cancel decisions succeeds in one transaction', r ~ '"ok": true' and r ~ '"reassigned": 4' and r ~ '"cancelled": 2', r);
  res := res || pg_temp.line('   reassigned appointments keep date/time and move to the chosen colleague', (select staff_id from public.appointments where id = a1) = st3 and (select starts_at from public.appointments where id = a1) = pg_temp.at_(d1,'10:00')
        and (select staff_id from public.appointments where id = a2) = st2 and (select staff_id from public.appointments where id = a5) = st3);
  res := res || pg_temp.line('   an appointment awaiting payment stays awaiting payment after reassignment', (select status::text from public.appointments where id = a4) = 'pending_payment' and (select staff_id from public.appointments where id = a4) = st2);
  res := res || pg_temp.line('   cancelled appointments are marked cancelled by the business', (select status::text from public.appointments where id = a3) = 'cancelled_by_business' and (select status::text from public.appointments where id = a6) = 'cancelled_by_business');
  res := res || pg_temp.line('   a paid deposit is refunded in full when the business cancels', (select refund_due_minor from public.appointments where id = a6) = 15000 and (select payment_status from public.appointments where id = a6) = 'refund_pending');
  res := res || pg_temp.line('   customers are told, in the agreed wording, that their professional changed', exists (select 1 from public.notifications where user_id = C1 and type = 'booking_professional_changed' and appointment_id = a1
        and body like 'Your appointment is still confirmed. Your assigned professional has changed to Cara. Your appointment date and time remain unchanged.%'));
  res := res || pg_temp.line('   customers are told, in the agreed wording, that the business cancelled', exists (select 1 from public.notifications where user_id = C3 and type = 'booking_cancelled' and appointment_id = a6
        and body like 'Unfortunately, your appointment has been cancelled by the business. Please review your booking details for next steps regarding your deposit or refund.%'));
  res := res || pg_temp.line('   replacement staff are notified of new assignments', exists (select 1 from public.notifications where user_id = S3 and type = 'booking_assigned' and appointment_id = a1) and exists (select 1 from public.notifications where user_id = S2 and type = 'booking_assigned' and appointment_id = a2));
  res := res || pg_temp.line('   business administrators are notified of the cancellations', exists (select 1 from public.notifications where user_id = MG and type = 'booking_cancelled' and appointment_id = a3));

  -- access / history
  res := res || pg_temp.line('3. the staff member''s access to THIS business is revoked immediately', pg_temp.cnt(S1, format('public.appointments where business_id = %L', A)) = '0' and not exists (select 1 from public.business_members where business_id = A and user_id = S1));
  res := res || pg_temp.line('   their other businesses are untouched (owner at one, staff at another)', pg_temp.run_as(S1, $q$select count(*)::text from public.my_workspaces()$q$) = '2');
  res := res || pg_temp.line('   their HYGIEIA account still exists', exists (select 1 from auth.users where id = S1));
  res := res || pg_temp.line('   they are no longer offered to customers', pg_temp.book(C2, A, cut, st1, pg_temp.at_(d1,'16:00'), 'rk-after')->>'reason' = 'staff_not_eligible');
  res := res || pg_temp.line('   completed history is preserved and untouched', (select staff_id from public.appointments where id = a_hist) = st1 and (select status::text from public.appointments where id = a_hist) = 'completed');
  res := res || pg_temp.line('   their pending time-off request was closed', (select status from public.staff_time_off_requests where staff_id = st1 limit 1) = 'cancelled');
  res := res || pg_temp.line('   the appointment in progress was left alone and still belongs to Sarah', (select staff_id from public.appointments where id = a_prog) = st1 and (select status::text from public.appointments where id = a_prog) = 'confirmed');
  res := res || pg_temp.line('   it is not forgotten: the business is told it still needs attention', pg_temp.run_as(O, format($q$select (select appointments from public.staff_with_orphaned_appointments(%L) where staff_id = %L)::text$q$, A, st1)) = '1');
  res := res || pg_temp.line('   and managers can still see it', pg_temp.cnt(MG, format('public.appointments where id = %L', a_prog)) = '1');

  -- audit
  res := res || pg_temp.line('4. audit records who, when, why and what happened', exists (select 1 from public.staff_removal_audit where business_id = A and performed_by = O and staff_name = 'Sarah' and reason = 'Moved to another city'
        and mode = 'finalize' and (summary->>'reassigned')::int = 4 and (summary->>'cancelled')::int = 2 and jsonb_array_length(details) = 6));
  res := res || pg_temp.line('   it names who received each reassigned appointment', exists (select 1 from public.staff_removal_audit au, jsonb_array_elements(au.details) dd where dd->>'action' = 'reassigned' and dd->>'to_name' = 'Cara'));
  res := res || pg_temp.line('   it records the refund owed on cancelled paid bookings', exists (select 1 from public.staff_removal_audit au, jsonb_array_elements(au.details) dd where dd->>'action' = 'cancelled' and (dd->>'refund_minor')::int = 15000));
  res := res || pg_temp.line('   staff cannot read the audit log', pg_temp.cnt(S2, 'public.staff_removal_audit') = '0');
  res := res || pg_temp.line('   the owner can', pg_temp.cnt(O, 'public.staff_removal_audit')::int >= 1);

  -- finishing the in-progress one lets the removal complete
  update public.appointments set status = 'completed' where id = a_prog;
  r := pg_temp.run_as(MG, format($q$select public.resolve_staff_appointments(%L,%L,'[]')::text$q$, A, st1));
  res := res || pg_temp.line('   once the last appointment is finished the removal completes', r ~ '"ok": true' and (select removed_at is not null from public.staff_members where id = st1), r);

  -- ═══ C: keep appointments temporarily ═══
  r := pg_temp.remove(O, A, st3, 'deactivate_keep', '[]', 'Extended leave');
  res := res || pg_temp.line('5. "keep appointments temporarily" revokes access immediately', r ~ '"ok": true' and pg_temp.cnt(S3, format('public.appointments where business_id = %L', A)) = '0' and not exists (select 1 from public.business_members where business_id = A and user_id = S3), r);
  res := res || pg_temp.line('   their appointments stay assigned and visible to the owner and managers', pg_temp.cnt(O, format('public.appointments where staff_id = %L and status = ''confirmed''', st3)) = '2' and pg_temp.cnt(MG, format('public.appointments where staff_id = %L and status = ''confirmed''', st3)) = '2');
  res := res || pg_temp.line('   their schedule is not offered for new bookings', pg_temp.book(C2, A, cut, st3, pg_temp.at_(d1,'15:00'), 'rk-key-st3')->>'reason' = 'staff_not_eligible');
  res := res || pg_temp.line('   they are flagged as needing attention (2 appointments)', pg_temp.run_as(O, format($q$select (select appointments from public.staff_with_orphaned_appointments(%L) where staff_id = %L)::text$q$, A, st3)) = '2');
  r := pg_temp.run_as(MG, format($q$select public.resolve_staff_appointments(%L,%L,%L::jsonb)::text$q$, A, st3,
        (select jsonb_agg(jsonb_build_object('appointment_id', id, 'action', 'reassign', 'to_staff', st2))::text from public.appointments where staff_id = st3 and status = 'confirmed')));
  res := res || pg_temp.line('   the owner or manager can reassign the remainder later', r ~ '"reassigned": 2' and (select count(*) from public.appointments where staff_id = st2 and status = 'confirmed') >= 3, r);
  res := res || pg_temp.line('   and the removal then completes by itself', (select removed_at is not null from public.staff_members where id = st3));
  res := res || pg_temp.line('   the audit shows both steps', (select count(*) from public.staff_removal_audit where staff_name = 'Cara') = 2);

  -- ═══ no upcoming appointments ═══
  insert into public.staff_members (business_id, display_name) values (A,'Dan') returning id into dan;
  r := pg_temp.remove(O, A, dan, 'finalize', '[]');
  res := res || pg_temp.line('6. removing someone with no upcoming appointments is immediate', r ~ '"ok": true' and (select removed_at is not null from public.staff_members where id = dan), r);

  -- ═══ dozens of appointments, bulk reassignment from the preview ═══
  insert into public.staff_members (business_id, display_name) values (A,'Many Bookings') returning id into x30;
  insert into public.service_staff values (cut, x30);
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    select A, cut, C1, pg_temp.at_(d1 + 10 + g, '10:00'), pg_temp.at_(d1 + 10 + g, '11:00'), x30, pg_temp.at_(d1 + 10 + g, '10:00'), pg_temp.at_(d1 + 10 + g, '11:00'), 'HYG-BULK' || lpad(g::text, 2, '0'), 'confirmed', x30, 50000 from generate_series(1, 30) g;
  pv := pg_temp.j(pg_temp.run_as(O, format($q$select public.staff_removal_preview(%L,%L)::text$q$, A, x30)));
  res := res || pg_temp.line('7. a professional with dozens of bookings: all 30 can be bulk-reassigned', (pv#>>'{counts,upcoming}')::int = 30 and (pv#>>'{counts,reassignable}')::int = 30, pv#>>'{counts}');
  plan := (select jsonb_agg(jsonb_build_object('appointment_id', u->>'appointment_id', 'action', 'reassign', 'to_staff', u#>>'{candidates,0,staff_id}')) from jsonb_array_elements(pv->'upcoming') u);
  r := pg_temp.remove(O, A, x30, 'finalize', plan);
  res := res || pg_temp.line('   bulk removal moves every appointment atomically', r ~ '"reassigned": 30' and (select count(*) from public.appointments where staff_id = x30 and status = 'confirmed') = 0, r);

  -- ═══ people who cannot be removed / cannot remove themselves ═══
  insert into public.staff_members (business_id, display_name, user_id) values (A,'Owner Pro', O) returning id into sto;
  res := res || pg_temp.line('8. the owner cannot remove themselves', pg_temp.remove(O, A, sto, 'finalize', '[]') ~ 'yourself', '');
  res := res || pg_temp.line('   a manager cannot remove the owner', pg_temp.remove(MG, A, sto, 'finalize', '[]') ~ 'forbidden|owner');
  res := res || pg_temp.line('   staff have no way to remove themselves', pg_temp.run_as(S2, format($q$select public.remove_member_access(%L,%L)::text$q$, A, S2)) ~ 'forbidden|yourself|upcoming');
  perform pg_temp.run_as(S2, format($q$select public.request_to_leave(%L,'I am moving')::text$q$, A));
  res := res || pg_temp.line('   instead they can ask to leave; the owner is notified and decides', exists (select 1 from public.notifications where user_id = O and type = 'leave_request' and business_id = A)
        and exists (select 1 from public.business_members where business_id = A and user_id = S2));
  res := res || pg_temp.line('   the old self-service "leave" no longer exists', pg_temp.run_as(S2, format($q$select public.leave_business(%L)::text$q$, A)) ~ '^ERR');

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), (select count(*) from unnest(res) z where z like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
