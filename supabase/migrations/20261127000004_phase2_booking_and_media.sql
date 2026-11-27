-- HYGIEIA Phase 2 — opening hours, booking integrity, discovery view, media storage.
-- Requires migrations 0001–0003.

-- ───────────────── opening hours (Asia/Manila local times) ─────────────────
create table if not exists public.business_hours (
  business_id uuid not null references public.businesses(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  opens time,
  closes time,
  is_closed boolean not null default false,
  primary key (business_id, weekday),
  check (is_closed or (opens is not null and closes is not null and closes > opens))
);
alter table public.business_hours enable row level security;
create policy business_hours_read on public.business_hours for select
  using (public.is_published_business(business_id) or public.is_business_member(business_id));
create policy business_hours_write on public.business_hours for all
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));

-- ───────────────── booking integrity ─────────────────
-- Server decides ends_at and rejects invalid / overlapping requests; clients can't forge these.
create or replace function public.validate_appointment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_service public.services;
begin
  -- Terminal statuses (cancelled/completed/no_show) must stay editable even if the service was later removed.
  if new.status not in ('requested','confirmed') then return new; end if;
  if new.service_id is null then raise exception 'service required'; end if;
  select * into v_service from public.services
   where id = new.service_id and business_id = new.business_id and is_active;
  if not found then raise exception 'invalid service for this business'; end if;

  if tg_op = 'INSERT' and new.starts_at <= now() then
    raise exception 'appointment must be in the future';
  end if;

  new.ends_at := new.starts_at + make_interval(mins => v_service.duration_minutes);

  if new.status in ('requested','confirmed') and exists (
    select 1 from public.appointments a
     where a.business_id = new.business_id
       and a.id is distinct from new.id
       and a.status = 'confirmed'
       and tstzrange(a.starts_at, a.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'that time is no longer available';
  end if;
  return new;
end $$;

drop trigger if exists appointments_validate on public.appointments;
create trigger appointments_validate before insert or update of starts_at, service_id, status on public.appointments
  for each row execute function public.validate_appointment();

-- Busy windows only (no customer data) so the app can offer free slots.
create or replace function public.get_busy_slots(p_business uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.starts_at, a.ends_at from public.appointments a
   where a.business_id = p_business and a.status = 'confirmed'
     and a.starts_at < p_to and a.ends_at > p_from
     and public.is_published_business(p_business);
$$;
revoke all on function public.get_busy_slots(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_busy_slots(uuid, timestamptz, timestamptz) to anon, authenticated;

-- ───────────────── discovery listing (RLS applies: security_invoker) ─────────────────
create or replace view public.business_listings with (security_invoker = true) as
select
  b.id, b.slug, b.name, b.tagline, b.description, b.cover_image_url, b.logo_url,
  b.city_municipality, b.barangay, b.price_tier, b.is_verified,
  coalesce((select min(s.price_minor) from public.services s where s.business_id = b.id and s.is_active), 0) as min_price_minor,
  coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id), 0) as avg_rating,
  (select count(*) from public.reviews r where r.business_id = b.id) as review_count,
  coalesce((select array_agg(c.slug) from public.business_category_links l
            join public.business_categories c on c.id = l.category_id where l.business_id = b.id), '{}') as category_slugs
from public.businesses b
where b.is_published;
grant select on public.business_listings to anon, authenticated;

-- ───────────────── media storage ─────────────────
insert into storage.buckets (id, name, public)
values ('business-media', 'business-media', true)
on conflict (id) do nothing;

-- Objects live under <business_id>/…; only members of that business may write.
create policy business_media_read on storage.objects for select using (bucket_id = 'business-media');
create policy business_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));
create policy business_media_update on storage.objects for update to authenticated
  using (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));
create policy business_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));

-- ───────────────── customer contact for a business's own appointments ─────────────────
-- Profiles are private (own-row RLS). Members may see name/phone ONLY for people who booked with their business.
create or replace function public.get_appointment_customers(p_business uuid)
returns table (appointment_id uuid, full_name text, phone text)
language sql stable security definer set search_path = public as $$
  select a.id, p.full_name, p.phone
    from public.appointments a
    join public.profiles p on p.id = a.customer_user_id
   where a.business_id = p_business and public.is_business_member(p_business);
$$;
revoke all on function public.get_appointment_customers(uuid) from public;
grant execute on function public.get_appointment_customers(uuid) to authenticated;
