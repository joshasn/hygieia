-- Phase 8: attach inspiration (a published post or the customer's own private reference photo) to a booking.
-- The booking engine is unchanged; references are written after create_booking succeeds and are removed when the booking is lost.

create table if not exists public.booking_references (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  post_id        uuid references public.inspiration_media(id) on delete cascade,
  reference_id   uuid references public.customer_references(id) on delete cascade,
  created_at     timestamptz not null default now(),
  constraint booking_references_one_source check ((post_id is not null)::int + (reference_id is not null)::int = 1)
);
create unique index if not exists booking_references_post_uq on public.booking_references (appointment_id, post_id) where post_id is not null;
create unique index if not exists booking_references_ref_uq on public.booking_references (appointment_id, reference_id) where reference_id is not null;
create index if not exists booking_references_appt_idx on public.booking_references (appointment_id);
create index if not exists booking_references_post_idx on public.booking_references (post_id) where post_id is not null;

alter table public.booking_references enable row level security;
revoke all on public.booking_references from anon, authenticated;
grant select on public.booking_references to authenticated;
-- Read = anyone who can already read that appointment (the customer, owners/managers, the assigned professional). RLS on appointments applies inside.
create policy booking_references_read on public.booking_references for select to authenticated
  using (exists (select 1 from public.appointments a where a.id = booking_references.appointment_id));

-- Maximum 5 per booking.
create or replace function public._booking_refs_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.booking_references where appointment_id = new.appointment_id) >= 5 then raise exception 'too_many_references'; end if;
  return new;
end $$;
drop trigger if exists booking_references_limit on public.booking_references;
create trigger booking_references_limit before insert on public.booking_references for each row execute function public._booking_refs_limit();

-- A customer's private photo becomes readable to the business ONLY while a booking reference points at it (and only to people who can read that booking).
create policy customer_references_shared_read on public.customer_references for select to authenticated
  using (exists (select 1 from public.booking_references br where br.reference_id = customer_references.id));
create policy customer_refs_booking_read on storage.objects for select to authenticated
  using (bucket_id = 'customer-references' and exists (select 1 from public.customer_references r where r.storage_path = storage.objects.name));

-- ---------------------------------------------------------------- writes (customer only, live bookings only)
create or replace function public.attach_booking_references(p_appointment uuid, p_posts uuid[] default '{}', p_references uuid[] default '{}')
returns integer language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment', 'confirmed') then raise exception 'booking_not_active'; end if;

  -- only published work of a published business; anything else is skipped silently (nothing about unpublished posts leaks)
  insert into public.booking_references (appointment_id, user_id, post_id)
  select a.id, uid, m.id from public.inspiration_media m
    join public.businesses b on b.id = m.business_id and b.is_published and b.status = 'active'
   where m.id = any (coalesce(p_posts, '{}')) and m.status = 'published'
  on conflict do nothing;
  -- only the caller's own private photos; someone else's ids are skipped silently
  insert into public.booking_references (appointment_id, user_id, reference_id)
  select a.id, uid, r.id from public.customer_references r where r.id = any (coalesce(p_references, '{}')) and r.user_id = uid
  on conflict do nothing;
  return (select count(*)::int from public.booking_references where appointment_id = a.id);
end $$;

create or replace function public.detach_booking_reference(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.booking_references br using public.appointments a
   where br.id = p_id and a.id = br.appointment_id and a.customer_user_id = auth.uid() and a.status in ('pending_payment', 'confirmed');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'forbidden'; end if;
end $$;

-- ---------------------------------------------------------------- read (same audience as the appointment itself)
create or replace function public.get_booking_references(p_appointment uuid)
returns table (id uuid, post_id uuid, reference_id uuid, image_url text, title text, business_name text, business_slug text,
               post_available boolean, reference_path text, reference_title text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_team boolean;
begin
  if uid is null then return; end if;
  select * into a from public.appointments x where x.id = p_appointment;
  if not found then return; end if;
  -- coalesce: for someone who is not the assigned professional the comparison is NULL, which must count as "no" (a NULL here would skip the exit below)
  v_team := coalesce(public.has_perm(a.business_id, 'view_all_appointments'), false) or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false);
  if a.customer_user_id <> uid and not v_team then return; end if;
  return query
    select br.id, br.post_id, br.reference_id,
           case when ok.visible then m.image_url end, case when ok.visible then coalesce(m.title, m.caption) end,
           case when ok.visible then b.name end, case when ok.visible then b.slug::text end,
           (br.post_id is null) or ok.visible,
           r.storage_path, r.title, br.created_at
      from public.booking_references br
      left join public.inspiration_media m on m.id = br.post_id
      left join public.businesses b on b.id = m.business_id
      left join public.customer_references r on r.id = br.reference_id
      cross join lateral (select (m.status = 'published' and b.is_published and b.status = 'active') or (v_team and m.business_id = a.business_id) as visible) ok
     where br.appointment_id = a.id
     order by br.created_at;
end $$;

-- ---------------------------------------------------------------- no orphans: a lost booking takes its references with it
create or replace function public._purge_booking_references() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('cancelled_by_customer', 'cancelled_by_business', 'expired', 'refunded') and old.status is distinct from new.status then
    delete from public.booking_references where appointment_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists appointments_purge_references on public.appointments;
create trigger appointments_purge_references after update of status on public.appointments for each row execute function public._purge_booking_references();

revoke all on function public.attach_booking_references(uuid,uuid[],uuid[]), public.detach_booking_reference(uuid), public.get_booking_references(uuid) from public, anon;
grant execute on function public.attach_booking_references(uuid,uuid[],uuid[]), public.detach_booking_reference(uuid), public.get_booking_references(uuid) to authenticated;
