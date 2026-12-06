-- Rolled-back test for My Style. Contains migration 20261129000002 so it can be validated before it is applied; expect "ERROR: RESULTS (N checks, 0 failures)".
-- My Style (Phase 3): one private row per customer. Nothing else in the app writes to it and no business, staff or admin role can read it.
-- Saved inspiration, AI designs, favourites and appointment history stay in their own tables; My Style only holds what the customer typed in.
create table if not exists public.customer_style_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  categories text[] not null default '{}' check (cardinality(categories) <= 9),
  colors text[] not null default '{}' check (cardinality(colors) <= 12),
  styles text[] not null default '{}' check (cardinality(styles) <= 20),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object' and length(attributes::text) <= 4000),
  use_for_personalization boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger customer_style_profiles_updated before update on public.customer_style_profiles for each row execute function public.set_updated_at();

alter table public.customer_style_profiles enable row level security;
drop policy if exists style_profile_owner_read on public.customer_style_profiles;
create policy style_profile_owner_read on public.customer_style_profiles for select to authenticated using (user_id = auth.uid());
-- Writes only through the functions below (they validate). No direct insert/update/delete from clients.
revoke all on public.customer_style_profiles from anon, authenticated;
grant select on public.customer_style_profiles to authenticated;

create or replace function public._style_list_ok(p_list text[], p_max int, p_len int) returns boolean language sql immutable as $$
  select p_list is not null and cardinality(p_list) <= p_max
     and not exists (select 1 from unnest(p_list) v where v is null or length(btrim(v)) = 0 or length(v) > p_len);
$$;

create or replace function public.get_my_style() returns setof public.customer_style_profiles
language sql stable security invoker set search_path = public as $$
  select * from public.customer_style_profiles where user_id = auth.uid();
$$;

create or replace function public.save_my_style(p_categories text[], p_colors text[], p_styles text[], p_attributes jsonb, p_use boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  known text[] := array['nails','hair','lashes','tattoos','barbers','esthetics','massage','pet-grooming','auto-detailing'];
  k text; v jsonb; e jsonb;
begin
  if uid is null then raise exception 'Sign in to save your style.'; end if;
  p_categories := coalesce(p_categories, '{}'); p_colors := coalesce(p_colors, '{}'); p_styles := coalesce(p_styles, '{}'); p_attributes := coalesce(p_attributes, '{}'::jsonb);
  if not public._style_list_ok(p_categories, 9, 30) or exists (select 1 from unnest(p_categories) c where not (c = any (known))) then raise exception 'Choose valid categories.'; end if;
  if not public._style_list_ok(p_colors, 12, 40) then raise exception 'Too many colors, or one is too long.'; end if;
  if not public._style_list_ok(p_styles, 20, 40) then raise exception 'Too many styles, or one is too long.'; end if;
  if jsonb_typeof(p_attributes) <> 'object' or length(p_attributes::text) > 4000 then raise exception 'Those details are too long.'; end if;
  for k, v in select * from jsonb_each(p_attributes) loop
    if not (k = any (p_categories)) or jsonb_typeof(v) <> 'object' then raise exception 'Details must belong to a chosen category.'; end if;
    for e in select value from jsonb_each(v) loop
      if jsonb_typeof(e) = 'string' then if length(e #>> '{}') > 40 then raise exception 'A detail is too long.'; end if;
      elsif jsonb_typeof(e) = 'array' then
        if jsonb_array_length(e) > 12 or exists (select 1 from jsonb_array_elements(e) x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 40) then raise exception 'A detail is too long.'; end if;
      else raise exception 'Invalid detail.'; end if;
    end loop;
  end loop;
  insert into public.customer_style_profiles (user_id, categories, colors, styles, attributes, use_for_personalization)
    values (uid, p_categories, p_colors, p_styles, p_attributes, coalesce(p_use, true))
  on conflict (user_id) do update set categories = excluded.categories, colors = excluded.colors, styles = excluded.styles,
    attributes = excluded.attributes, use_for_personalization = excluded.use_for_personalization;
end $$;

-- Deletes everything the customer saved in My Style. Their boards, designs, favourites and bookings are untouched.
create or replace function public.clear_my_style() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from public.customer_style_profiles where user_id = auth.uid();
end $$;

revoke all on function public._style_list_ok(text[],int,int), public.get_my_style(), public.save_my_style(text[],text[],text[],jsonb,boolean), public.clear_my_style() from public, anon;
grant execute on function public.get_my_style(), public.save_my_style(text[],text[],text[],jsonb,boolean), public.clear_my_style() to authenticated;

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
  U1 uuid := '00000000-0000-4000-8000-0000000000e1'; U2 uuid := '00000000-0000-4000-8000-0000000000e2'; OWN uuid := '00000000-0000-4000-8000-0000000000e3';
  biz uuid; r text; res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role) values (U1,'u1@hygieia-test.invalid','authenticated','authenticated'),(U2,'u2@hygieia-test.invalid','authenticated','authenticated'),(OWN,'o@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-ms','MS Studio', true, OWN) returning id into biz;
  insert into public.business_members (business_id, user_id, role) values (biz, OWN, 'owner');

  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails,hair}','{burgundy,nude}','{chrome,layered}','{"nails":{"shape":"almond","finish":["glossy","chrome"]}}'::jsonb, true)::text$q$);
  res := res || pg_temp.line('customer can save their style', r not like 'ERR%', r);
  r := pg_temp.run_as(U1, 'select count(*)::text from public.get_my_style()');
  res := res || pg_temp.line('customer reads it back', r = '1', r);
  r := pg_temp.run_as(U2, 'select count(*)::text from public.get_my_style()');
  res := res || pg_temp.line('another customer sees nothing', r = '0', r);
  r := pg_temp.run_as(U2, 'select count(*)::text from public.customer_style_profiles');
  res := res || pg_temp.line('another customer sees nothing through the table', r = '0', r);
  r := pg_temp.run_as(OWN, 'select count(*)::text from public.customer_style_profiles');
  res := res || pg_temp.line('business owner cannot read a customer style', r = '0', r);
  r := pg_temp.run_as(U1, $q$update public.customer_style_profiles set colors = '{x}'$q$);
  res := res || pg_temp.line('no direct writes from clients', r like 'ERR%', r);
  r := pg_temp.run_as(U1, $q$delete from public.customer_style_profiles$q$);
  res := res || pg_temp.line('no direct deletes from clients', r like 'ERR%', r);
  r := pg_temp.run_as(U1, 'select count(*)::text from public.customer_style_profiles', 'anon');
  res := res || pg_temp.line('guests cannot read it', r like 'ERR%' or r = '0', r);
  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails}','{}','{}','{}'::jsonb)::text$q$, 'anon');
  res := res || pg_temp.line('guests cannot save', r like 'ERR%', r);

  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails}','{pink}','{minimal}','{"nails":{"shape":"square"}}'::jsonb, false)::text$q$);
  res := res || pg_temp.line('editing replaces the old values', r not like 'ERR%' and (select colors = '{pink}' and not use_for_personalization from public.customer_style_profiles where user_id = U1), r);
  r := pg_temp.run_as(U1, $q$select public.save_my_style('{bogus}','{}','{}','{}'::jsonb)::text$q$);
  res := res || pg_temp.line('unknown category rejected', r like 'ERR%', r);
  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails}','{}','{}','{"hair":{"length":"short"}}'::jsonb)::text$q$);
  res := res || pg_temp.line('details for an unchosen category rejected', r like 'ERR%', r);
  r := pg_temp.run_as(U1, format($q$select public.save_my_style('{nails}',array[%L],'{}','{}'::jsonb)::text$q$, repeat('x', 41)));
  res := res || pg_temp.line('over-long color rejected', r like 'ERR%', r);
  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails}','{}','{}','{"nails":{"shape":{"a":1}}}'::jsonb)::text$q$);
  res := res || pg_temp.line('nested junk in details rejected', r like 'ERR%', r);
  r := pg_temp.run_as(U1, $q$select public.save_my_style('{nails}','{a,b,c,d,e,f,g,h,i,j,k,l,m}','{}','{}'::jsonb)::text$q$);
  res := res || pg_temp.line('too many colors rejected', r like 'ERR%', r);

  r := pg_temp.run_as(U2, $q$select public.clear_my_style()::text$q$);
  res := res || pg_temp.line('clearing someone with no profile is harmless', r not like 'ERR%', r);
  res := res || pg_temp.line('...and does not touch another customer', exists (select 1 from public.customer_style_profiles where user_id = U1));
  r := pg_temp.run_as(U1, $q$select public.clear_my_style()::text$q$);
  res := res || pg_temp.line('customer can delete their style', r not like 'ERR%' and not exists (select 1 from public.customer_style_profiles where user_id = U1), r);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), (select count(*) from unnest(res) e(l) where l like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
