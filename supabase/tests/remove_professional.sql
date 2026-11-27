-- Rolled-back test for remove_professional(). Paste into the SQL editor; expect "ERROR: RESULTS (N checks, 0 failures)".
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text; n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if lower(left(ltrim(p_sql), 6)) = 'select' then execute p_sql into v; v := coalesce(v, 'ok'); else execute p_sql; get diagnostics n = row_count; v := 'rows=' || n; end if;
  exception when others then reset role; return 'ERR: ' || sqlerrm; end;
  reset role; return v;
end $f$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000f0'; X uuid := '00000000-0000-4000-8000-0000000000f1'; C uuid := '00000000-0000-4000-8000-0000000000f2';
  biz uuid; svc uuid; pa uuid; pb uuid; ap uuid; hist uuid; r text; res text[] := '{}';
  d date := (now() at time zone 'Asia/Manila')::date + 3;
  ok boolean;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated'),(C,'c@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-rm','Remove Test', true, O) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner'), (biz, X, 'staff');
  insert into public.subscriptions (business_id, plan_id, status) select biz, id, 'active'::public.subscription_status from public.plans where code = 'professional';
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed) select biz, g, '09:00'::time, '18:00'::time, false from generate_series(0,6) g;
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Cut',50000,60) returning id into svc;
  insert into public.staff_members (business_id, display_name) values (biz,'No Account Anna') returning id into pa;
  insert into public.staff_members (business_id, display_name) values (biz,'Backup Ben') returning id into pb;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svc, C, ((d::text || ' 10:00')::timestamp) at time zone 'Asia/Manila', ((d::text || ' 11:00')::timestamp) at time zone 'Asia/Manila', pa,
            ((d::text || ' 10:00')::timestamp) at time zone 'Asia/Manila', ((d::text || ' 11:00')::timestamp) at time zone 'Asia/Manila', 'HYG-RM0001', 'confirmed', pa, 50000) returning id into ap;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svc, C, now() - interval '5 days', now() - interval '5 days' + interval '1 hour', pa, now() - interval '5 days', now() - interval '5 days' + interval '1 hour', 'HYG-RM0002', 'completed', pa, 50000) returning id into hist;

  r := pg_temp.run_as(X, format($q$select public.remove_professional(%L)::text$q$, pa));
  res := res || (case when r ~ 'forbidden' then 'PASS  staff without the right cannot remove anyone' else 'FAIL  staff without the right cannot remove anyone <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.remove_professional(%L)::text$q$, pa));
  res := res || (case when r ~ 'upcoming appointments' then 'PASS  removing someone with upcoming bookings requires a replacement' else 'FAIL  upcoming bookings need a replacement <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.remove_professional(%L,%L)::text$q$, pa, pa));
  res := res || (case when r ~ 'different professional' then 'PASS  cannot hand bookings to the same person' else 'FAIL  same-person handover <-- ' || r end);
  r := pg_temp.run_as(O, format($q$select public.remove_professional(%L,%L)::text$q$, pa, pb));
  res := res || (case when r ~ '"ok": true' then 'PASS  removal succeeds with a replacement' else 'FAIL  removal with replacement <-- ' || r end);
  ok := (select staff_id from public.appointments where id = ap) = pb;
  res := res || (case when ok then 'PASS  upcoming booking moved to the colleague' else 'FAIL  upcoming booking moved' end);
  ok := (select staff_id from public.appointments where id = hist) = pa and (select status::text from public.appointments where id = hist) = 'completed';
  res := res || (case when ok then 'PASS  past appointment keeps its original professional' else 'FAIL  history preserved' end);
  ok := exists (select 1 from public.staff_members where id = pa and not is_active and removed_at is not null);
  res := res || (case when ok then 'PASS  the profile is kept (deactivated), not deleted' else 'FAIL  profile kept' end);
  r := pg_temp.run_as(O, format($q$select public.remove_professional(%L)::text$q$, pa));
  res := res || (case when r ~ 'already removed' then 'PASS  removing twice is refused' else 'FAIL  removing twice <-- ' || r end);
  r := pg_temp.run_as(C, format($q$select count(*)::text from public.get_available_slots(%L,%L,%L,%L)$q$, biz, svc, d, pa));
  res := res || (case when r = '0' then 'PASS  a removed professional is never offered for booking' else 'FAIL  removed professional offered <-- ' || r end);
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), (select count(*) from unnest(res) z where z like 'FAIL%'), array_to_string(res, E'\n');
end $t$;
