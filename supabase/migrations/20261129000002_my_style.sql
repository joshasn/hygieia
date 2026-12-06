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
