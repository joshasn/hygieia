-- Rolled-back test for verified reviews. Includes migration 20261129000004 so it can be validated before applying; expect "ERROR: RESULTS (N checks, 0 failures)".
-- Verified reviews (Phase 4). A review can only be written by the customer of a COMPLETED appointment, once per appointment.
-- Before this, the reviews_insert policy let any signed-in user review any published business, so ratings could be unverified.
-- Direct inserts are removed; submit_review is the only way in. Editing or deleting your own review is unchanged.
drop policy if exists reviews_insert on public.reviews;
revoke insert on public.reviews from anon, authenticated;

create or replace function public.submit_review(p_appointment uuid, p_rating integer, p_body text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_id uuid; v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if uid is null then raise exception 'Sign in to leave a review.'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
  if v_body is not null and length(v_body) > 1000 then raise exception 'Keep your review under 1000 characters.'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'You can only review your own appointments.'; end if;
  if a.status <> 'completed' then raise exception 'You can review an appointment once it is completed.'; end if;
  if public.is_business_member(a.business_id) then raise exception 'You can''t review your own business.'; end if;
  if exists (select 1 from public.reviews r where r.appointment_id = a.id) then raise exception 'You have already reviewed this appointment.'; end if;
  insert into public.reviews (business_id, user_id, appointment_id, rating, body) values (a.business_id, uid, a.id, p_rating, v_body) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_review(uuid,integer,text) from public, anon;
grant execute on function public.submit_review(uuid,integer,text) to authenticated;

create or replace function pg_temp.run_as(p_uid uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $f$
declare v text; n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
  begin
    if lower(left(ltrim(p_sql), 6)) = 'select' then execute p_sql into v; v := coalesce(v, 'ok');
    else execute p_sql; get diagnostics n = row_count; v := 'rows=' || n; end if;
  exception when others then reset role; return 'ERR: ' || sqlerrm; end;
  reset role; return v;
end $f$;
create or replace function pg_temp.line(p_name text, p_ok boolean, p_detail text default '') returns text language sql as
$$ select case when coalesce(p_ok, false) then 'PASS  ' else 'FAIL  ' end || p_name || case when coalesce(p_ok, false) then '' else '   <-- ' || coalesce(p_detail, 'null') end $$;

do $test$
declare
  O uuid := '00000000-0000-4000-8000-0000000000f0'; C1 uuid := '00000000-0000-4000-8000-0000000000f1'; C2 uuid := '00000000-0000-4000-8000-0000000000f2';
  biz uuid; svc uuid; m1 uuid; apc uuid; apu uuid; r text; res text[] := '{}';
  d date := (now() at time zone 'Asia/Manila')::date - 3;
  t1 timestamptz := ((d::text || ' 10:00')::timestamp) at time zone 'Asia/Manila'; t2 timestamptz := ((d::text || ' 11:00')::timestamp) at time zone 'Asia/Manila';
  t3 timestamptz := ((d::text || ' 13:00')::timestamp) at time zone 'Asia/Manila'; t4 timestamptz := ((d::text || ' 14:00')::timestamp) at time zone 'Asia/Manila';
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(C1,'c1@hygieia-test.invalid','authenticated','authenticated'),(C2,'c2@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-rev','Review Studio', true, O) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, O, 'owner');
  insert into public.services (business_id, name, price_minor, duration_minutes) values (biz,'Gel Set',50000,60) returning id into svc;
  insert into public.staff_members (business_id, display_name, sort_order) values (biz,'Ana',1) returning id into m1;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svc, C1, t1, t2, m1, t1, t2, 'HYG-REV001', 'completed', m1, 50000) returning id into apc;
  insert into public.appointments (business_id, service_id, customer_user_id, starts_at, ends_at, resource_key, block_starts_at, block_ends_at, reference, status, staff_id, price_minor)
    values (biz, svc, C1, t3, t4, m1, t3, t4, 'HYG-REV002', 'confirmed', m1, 50000) returning id into apu;

  r := pg_temp.run_as(C1, format($q$select public.submit_review(%L, 5, 'Lovely')::text$q$, apc));
  res := res || pg_temp.line('customer can review their completed appointment', r not like 'ERR%', r);
  res := res || pg_temp.line('the review is tied to the appointment and business', exists (select 1 from public.reviews where appointment_id = apc and business_id = biz and user_id = C1 and rating = 5));
  r := pg_temp.run_as(C1, format($q$select public.submit_review(%L, 4, null)::text$q$, apc));
  res := res || pg_temp.line('only one review per appointment', r like 'ERR%already%', r);
  r := pg_temp.run_as(C1, format($q$select public.submit_review(%L, 5, null)::text$q$, apu));
  res := res || pg_temp.line('an appointment that is not completed cannot be reviewed', r like 'ERR%completed%', r);
  r := pg_temp.run_as(C2, format($q$select public.submit_review(%L, 1, 'fake')::text$q$, apc));
  res := res || pg_temp.line('another customer cannot review it', r like 'ERR%own appointments%', r);
  r := pg_temp.run_as(O, format($q$select public.submit_review(%L, 5, null)::text$q$, apc));
  res := res || pg_temp.line('the business cannot review its own appointment', r like 'ERR%', r);
  r := pg_temp.run_as(C1, format($q$select public.submit_review(%L, 9, null)::text$q$, apu));
  res := res || pg_temp.line('rating must be 1 to 5', r like 'ERR%', r);
  r := pg_temp.run_as(C1, format($q$select public.submit_review(%L, 5, %L)::text$q$, apc, repeat('x', 1001)));
  res := res || pg_temp.line('long reviews are rejected', r like 'ERR%', r);
  r := pg_temp.run_as(C2, format($q$insert into public.reviews (business_id, user_id, rating) values (%L, %L, 1)$q$, biz, C2));
  res := res || pg_temp.line('direct review inserts are no longer possible (unverified reviews)', r like 'ERR%', r);
  r := pg_temp.run_as(C1, $q$select public.submit_review(null, 5, null)::text$q$, 'anon');
  res := res || pg_temp.line('guests cannot review', r like 'ERR%', r);
  r := pg_temp.run_as(C1, format($q$update public.reviews set rating = 4 where appointment_id = %L$q$, apc));
  res := res || pg_temp.line('the author can still edit their own review', r = 'rows=1', r);
  r := pg_temp.run_as(C2, format($q$update public.reviews set rating = 1 where appointment_id = %L$q$, apc));
  res := res || pg_temp.line('nobody else can edit it', r = 'rows=0', r);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
