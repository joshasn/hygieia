-- ═════════════════════════ Business map discovery & location privacy ═════════════════════════
-- Reuses businesses.latitude / longitude / street_address / barangay / city_municipality / province.
-- Adds: formatted_address, location_visibility, is_home_based. Public coordinates are NEVER read from the table directly:
-- the exact address columns are made private (column privileges) and exposed only through the functions below.

alter table public.businesses
  add column if not exists formatted_address text,
  add column if not exists location_visibility text not null default 'hidden',
  add column if not exists is_home_based boolean not null default false,
  add column if not exists location_updated_at timestamptz;

alter table public.businesses drop constraint if exists businesses_location_visibility_check;
alter table public.businesses add constraint businesses_location_visibility_check check (location_visibility in ('exact','approximate','after_booking','hidden'));
alter table public.businesses drop constraint if exists businesses_location_needs_pin;
alter table public.businesses add constraint businesses_location_needs_pin check (location_visibility in ('hidden','after_booking') or (latitude is not null and longitude is not null));
alter table public.businesses drop constraint if exists businesses_coords_range;
alter table public.businesses add constraint businesses_coords_range check ((latitude is null or latitude between -90 and 90) and (longitude is null or longitude between -180 and 180));

-- Home-based businesses (from their approved application) are flagged so the privacy options apply.
update public.businesses b set is_home_based = true
  from public.business_applications a where a.business_id = b.id and a.business_type = 'home_based';

-- Efficient viewport / radius queries: bounding box on a btree, only for businesses that opted in to a public pin.
create index if not exists businesses_public_geo_idx on public.businesses (latitude, longitude)
  where is_published and status = 'active' and location_visibility in ('exact','approximate') and latitude is not null and longitude is not null;

-- ───────── column privileges: the exact address is not publicly selectable ─────────
revoke select on public.businesses from anon, authenticated;
grant select (id, slug, name, tagline, description, cover_image_url, logo_url, phone, email, region, province, city_municipality, barangay,
              price_tier, timezone, is_published, is_verified, created_by, created_at, updated_at, status, suspended_at, location_visibility, is_home_based)
  on public.businesses to anon, authenticated;

-- ───────── helpers ─────────
-- Public coordinates for a business: exact, or a deterministic offset of 300–600 m (cannot be averaged out by repeated requests).
create or replace function public._public_pin(p_lat double precision, p_lng double precision, p_vis text, p_id uuid)
returns table (lat double precision, lng double precision) language sql immutable as $$
  select case p_vis when 'exact' then p_lat
           when 'approximate' then p_lat + (300 + abs(hashtext(p_id::text)) % 300) * cos(radians((abs(hashtext(p_id::text || 'b')) % 360)::double precision)) / 111320.0 end,
         case p_vis when 'exact' then p_lng
           when 'approximate' then p_lng + (300 + abs(hashtext(p_id::text)) % 300) * sin(radians((abs(hashtext(p_id::text || 'b')) % 360)::double precision)) / (111320.0 * greatest(cos(radians(p_lat)), 0.01)) end
   where p_vis in ('exact','approximate') and p_lat is not null and p_lng is not null;
$$;

-- ───────── nearby / filtered discovery (used by BOTH list and map views) ─────────
drop function if exists public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer);
create or replace function public.nearby_businesses(
  p_q text default null, p_category text default null, p_min_price integer default null, p_max_price integer default null, p_min_rating numeric default null,
  p_open_now boolean default false, p_available_days integer default 0,
  p_center_lat double precision default null, p_center_lng double precision default null, p_radius_km double precision default null,
  p_min_lat double precision default null, p_min_lng double precision default null, p_max_lat double precision default null, p_max_lng double precision default null,
  p_require_pin boolean default false, p_sort text default 'name', p_limit integer default 30, p_offset integer default 0)
returns table (id uuid, slug text, name text, tagline text, logo_url text, cover_image_url text, city_municipality text, barangay text, category_slugs text[],
               min_price_minor integer, avg_rating numeric, review_count bigint, is_verified boolean, pin_lat double precision, pin_lng double precision,
               distance_km double precision, open_now boolean, today_opens text, today_closes text, location_visibility text, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Asia/Manila';
  v_wd int := extract(dow from v_now); v_t time := v_now::time;
  v_lat0 double precision := p_min_lat; v_lat1 double precision := p_max_lat; v_lng0 double precision := p_min_lng; v_lng1 double precision := p_max_lng;
  v_lim int := least(greatest(coalesce(p_limit, 30), 1), 100); v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if coalesce(p_available_days, 0) > 0 and auth.uid() is null then raise exception 'sign_in_required'; end if;
  p_available_days := least(coalesce(p_available_days, 0), 14);
  if p_center_lat is not null and p_center_lng is not null and p_radius_km is not null then
    v_lat0 := coalesce(v_lat0, p_center_lat - p_radius_km / 111.32); v_lat1 := coalesce(v_lat1, p_center_lat + p_radius_km / 111.32);
    v_lng0 := coalesce(v_lng0, p_center_lng - p_radius_km / (111.32 * greatest(cos(radians(p_center_lat)), 0.01)));
    v_lng1 := coalesce(v_lng1, p_center_lng + p_radius_km / (111.32 * greatest(cos(radians(p_center_lat)), 0.01)));
  end if;

  return query
  with base as (
    select b.id, b.slug::text as slug, b.name, b.tagline, b.logo_url, b.cover_image_url, b.city_municipality, b.barangay, b.is_verified, b.location_visibility,
           pin.lat as pin_lat, pin.lng as pin_lng,
           coalesce((select array_agg(c.slug) from public.business_category_links l join public.business_categories c on c.id = l.category_id where l.business_id = b.id), '{}') as category_slugs,
           (select min(s.price_minor) from public.services s where s.business_id = b.id and s.is_active)::int as min_price,
           coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id), 0) as avg_rating,
           (select count(*) from public.reviews r where r.business_id = b.id) as review_count,
           (select h.opens from public.business_hours h where h.business_id = b.id and h.weekday = v_wd and not h.is_closed limit 1) as opens,
           (select h.closes from public.business_hours h where h.business_id = b.id and h.weekday = v_wd and not h.is_closed limit 1) as closes
      from public.businesses b
      left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true
     where b.is_published and b.status = 'active'
       and (v_lat0 is null or (b.latitude between v_lat0 - 0.01 and v_lat1 + 0.01 and b.longitude between v_lng0 - 0.01 and v_lng1 + 0.01))
  ), scored as (
    select base.*,
           (base.opens is not null and v_t >= base.opens and v_t < base.closes
              and not exists (select 1 from public.blocked_dates d where d.business_id = base.id and d.staff_id is null and now() >= d.starts_at and now() < d.ends_at)) as is_open,
           case when p_center_lat is not null and base.pin_lat is not null then
             2 * 6371 * asin(sqrt(least(1, power(sin(radians(base.pin_lat - p_center_lat) / 2), 2) + cos(radians(p_center_lat)) * cos(radians(base.pin_lat)) * power(sin(radians(base.pin_lng - p_center_lng) / 2), 2)))) end as dist
      from base
  ), filtered as (
    select * from scored s
     where (p_q is null or p_q = '' or s.name ilike '%' || p_q || '%' or coalesce(s.city_municipality, '') ilike '%' || p_q || '%' or coalesce(s.barangay, '') ilike '%' || p_q || '%' or coalesce(s.tagline, '') ilike '%' || p_q || '%')
       and (p_category is null or p_category = any (s.category_slugs))
       and (p_min_price is null or s.min_price >= p_min_price) and (p_max_price is null or s.min_price <= p_max_price)
       and (p_min_rating is null or s.avg_rating >= p_min_rating)
       and (not coalesce(p_open_now, false) or s.is_open)
       and (not coalesce(p_require_pin, false) or s.pin_lat is not null)
       and (v_lat0 is null or (s.pin_lat is not null and s.pin_lat between v_lat0 and v_lat1 and s.pin_lng between v_lng0 and v_lng1))
       and (p_radius_km is null or p_center_lat is null or (s.dist is not null and s.dist <= p_radius_km))
       and (p_available_days = 0 or exists (
              select 1 from (select sv.id from public.services sv where sv.business_id = s.id and sv.is_active order by sv.price_minor limit 5) svc
               where exists (select 1 from generate_series(0, p_available_days - 1) dd
                              where exists (select 1 from public.get_available_slots(s.id, svc.id, v_now::date + dd, null)))))
  )
  select f.id, f.slug, f.name, f.tagline, f.logo_url, f.cover_image_url, f.city_municipality, f.barangay, f.category_slugs, coalesce(f.min_price, 0), f.avg_rating, f.review_count,
         f.is_verified, f.pin_lat, f.pin_lng, f.dist, f.is_open, substr(f.opens::text, 1, 5), substr(f.closes::text, 1, 5), f.location_visibility, count(*) over ()
    from filtered f
   order by (case when p_sort = 'distance' then f.dist end) asc nulls last,
            (case when p_sort = 'rating' then f.avg_rating end) desc nulls last,
            (case when p_sort = 'price_asc' then f.min_price end) asc nulls last,
            (case when p_sort = 'price_desc' then f.min_price end) desc nulls last,
            f.name asc, f.id
   limit v_lim offset v_off;
end $$;
revoke all on function public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer) from public;
grant execute on function public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer) to anon, authenticated;

-- ───────── public location for one business profile (respects the owner's choice) ─────────
create or replace function public.business_public_location(p_slug text)
returns table (lat double precision, lng double precision, visibility text, label text, address text)
language sql stable security definer set search_path = public as $$
  select pin.lat, pin.lng, b.location_visibility,
         nullif(concat_ws(', ', b.barangay, b.city_municipality), ''),
         case when b.location_visibility = 'exact' then coalesce(b.formatted_address, nullif(concat_ws(', ', b.street_address, b.barangay, b.city_municipality), '')) end
    from public.businesses b left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true
   where b.slug = p_slug::citext and b.is_published and b.status = 'active';
$$;
revoke all on function public.business_public_location(text) from public;
grant execute on function public.business_public_location(text) to anon, authenticated;

-- ───────── the private (exact) location, for the business's own team ─────────
create or replace function public.get_business_location(p_business uuid)
returns table (latitude double precision, longitude double precision, formatted_address text, street_address text, barangay text, city_municipality text, province text, region text,
               location_visibility text, is_home_based boolean, pin_lat double precision, pin_lng double precision)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_business_member(p_business) then raise exception 'forbidden'; end if;
  return query select b.latitude, b.longitude, b.formatted_address, b.street_address, b.barangay, b.city_municipality, b.province, b.region, b.location_visibility, b.is_home_based, pin.lat, pin.lng
    from public.businesses b left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true where b.id = p_business;
end $$;
revoke all on function public.get_business_location(uuid) from public, anon;
grant execute on function public.get_business_location(uuid) to authenticated;

create or replace function public.set_business_location(
  p_business uuid, p_lat double precision, p_lng double precision, p_formatted text, p_street text, p_barangay text, p_city text, p_province text, p_region text,
  p_visibility text, p_home_based boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses; v_owner boolean;
begin
  if not public.has_perm(p_business, 'manage_business_settings') then raise exception 'forbidden'; end if;
  select * into b from public.businesses where id = p_business;
  if not found then raise exception 'not found'; end if;
  v_owner := public.has_business_role(p_business, array['owner']::public.business_role[]);
  if p_visibility not in ('exact','approximate','after_booking','hidden') then raise exception 'Choose a valid location visibility.'; end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Provide both latitude and longitude.'; end if;
  if p_lat is not null and (p_lat not between 4 and 22 or p_lng not between 116 and 128) then raise exception 'That pin is outside the Philippines.'; end if;
  if p_visibility in ('exact','approximate') and p_lat is null then raise exception 'Place a map pin before making your location public.'; end if;
  if p_home_based is not null and p_home_based is distinct from b.is_home_based and not v_owner then raise exception 'Only the owner can change the home-based setting.'; end if;
  -- A home address is only made public by the owner's explicit choice.
  if coalesce(p_home_based, b.is_home_based) and p_visibility in ('exact','approximate') and p_visibility is distinct from b.location_visibility and not v_owner then
    raise exception 'Only the owner can make a home-based location public.'; end if;
  update public.businesses set latitude = p_lat, longitude = p_lng, formatted_address = nullif(trim(p_formatted), ''), street_address = nullif(trim(p_street), ''),
         barangay = nullif(trim(p_barangay), ''), city_municipality = nullif(trim(p_city), ''), province = nullif(trim(p_province), ''), region = nullif(trim(p_region), ''),
         location_visibility = p_visibility, is_home_based = coalesce(p_home_based, is_home_based), location_updated_at = now()
   where id = p_business;
end $$;
revoke all on function public.set_business_location(uuid,double precision,double precision,text,text,text,text,text,text,text,boolean) from public, anon;
grant execute on function public.set_business_location(uuid,double precision,double precision,text,text,text,text,text,text,text,boolean) to authenticated;

-- ───────── location of a business you booked with (shared after booking) ─────────
create or replace function public.booking_location(p_appointment uuid)
returns table (latitude double precision, longitude double precision, address text)
language sql stable security definer set search_path = public as $$
  select b.latitude, b.longitude, coalesce(b.formatted_address, nullif(concat_ws(', ', b.street_address, b.barangay, b.city_municipality), ''))
    from public.appointments a join public.businesses b on b.id = a.business_id
   where a.id = p_appointment and a.status in ('confirmed','pending_payment','completed')
     and (a.customer_user_id = auth.uid() or public.is_business_member(a.business_id));
$$;
revoke all on function public.booking_location(uuid) from public, anon;
grant execute on function public.booking_location(uuid) to authenticated;
