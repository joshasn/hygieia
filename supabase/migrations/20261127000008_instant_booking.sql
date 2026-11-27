-- HYGIEIA — Automatic instant booking
-- Server-side availability engine, transactional booking with double-booking prevention
-- (advisory lock + PostgreSQL exclusion constraint), deposits, payment-event handling,
-- cancellation / rescheduling policies, staff schedules, blocked dates and notifications.
-- Requires migrations 0001–0007.

create extension if not exists btree_gist;

-- ───────────────────────── new appointment status model ─────────────────────────
do $$ begin create type public.booking_status as enum
  ('pending_payment','confirmed','completed','cancelled_by_customer','cancelled_by_business','no_show','refunded','expired');
exception when duplicate_object then null; end $$;
-- 'expired' is an addition to the requested list: a payment hold that timed out / was abandoned (releases the slot).

drop trigger if exists appointments_validate on public.appointments;
drop function if exists public.validate_appointment();
drop policy if exists appointments_member on public.appointments;
drop policy if exists appointments_customer_request on public.appointments;
drop policy if exists appointments_customer_cancel on public.appointments;
drop function if exists public.get_busy_slots(uuid, timestamptz, timestamptz);

alter table public.appointments alter column status drop default;
alter table public.appointments alter column status type public.booking_status using (
  case status::text
    when 'requested' then 'cancelled_by_business'   -- legacy approval-queue requests are voided; nobody ever confirmed them
    when 'cancelled' then 'cancelled_by_customer'
    else status::text end)::public.booking_status;
alter table public.appointments alter column status set default 'confirmed';

-- ───────────────────────── staff, schedules, breaks, blocked dates ─────────────────────────
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) > 0),
  user_id uuid references auth.users(id) on delete set null,     -- optional: lets this person see their own schedule
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists staff_members_business_idx on public.staff_members (business_id) where is_active;

create table if not exists public.service_staff (
  service_id uuid not null references public.services(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  primary key (service_id, staff_id)
);

-- A staff member with no schedule rows follows the business opening hours.
create table if not exists public.staff_schedules (
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens time, closes time,
  is_off boolean not null default false,
  primary key (staff_id, weekday),
  check (is_off or (opens is not null and closes is not null and closes > opens))
);
create table if not exists public.staff_breaks (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts time not null, ends time not null check (ends > starts)
);
create table if not exists public.blocked_dates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_id uuid references public.staff_members(id) on delete cascade,   -- null = whole business (holiday, closure)
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists blocked_dates_business_idx on public.blocked_dates (business_id, starts_at);

-- ───────────────────────── per-business booking policy ─────────────────────────
create table if not exists public.booking_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  instant_booking_enabled boolean not null default true,
  bookings_paused boolean not null default false,
  min_notice_minutes integer not null default 60 check (min_notice_minutes between 0 and 43200),
  max_advance_days integer not null default 60 check (max_advance_days between 1 and 365),
  slot_interval_minutes integer not null default 30 check (slot_interval_minutes in (5,10,15,20,30,60)),
  default_buffer_before_minutes integer not null default 0 check (default_buffer_before_minutes between 0 and 240),
  default_buffer_after_minutes integer not null default 0 check (default_buffer_after_minutes between 0 and 240),
  deposit_type text not null default 'none' check (deposit_type in ('none','fixed','percentage','full')),
  deposit_value integer not null default 0 check (deposit_value >= 0),     -- centavos for 'fixed', percent for 'percentage'
  hold_minutes integer not null default 15 check (hold_minutes between 5 and 60),
  allow_customer_cancellation boolean not null default true,
  cancellation_window_hours integer not null default 24 check (cancellation_window_hours >= 0),
  early_cancel_refund text not null default 'full' check (early_cancel_refund in ('full','none')),
  late_cancel_refund text not null default 'none' check (late_cancel_refund in ('full','none')),
  allow_customer_reschedule boolean not null default true,
  reschedule_window_hours integer not null default 12 check (reschedule_window_hours >= 0),
  updated_at timestamptz not null default now(),
  check (deposit_type <> 'percentage' or deposit_value between 1 and 100),
  check (deposit_type <> 'fixed' or deposit_value > 0)
);
create trigger booking_settings_updated before update on public.booking_settings for each row execute function public.set_updated_at();

create or replace function public._create_booking_settings() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.booking_settings (business_id) values (new.id) on conflict do nothing; return new; end $$;
drop trigger if exists businesses_booking_settings on public.businesses;
create trigger businesses_booking_settings after insert on public.businesses for each row execute function public._create_booking_settings();
insert into public.booking_settings (business_id) select id from public.businesses on conflict do nothing;

alter table public.services
  add column if not exists buffer_before_minutes integer check (buffer_before_minutes is null or buffer_before_minutes between 0 and 240),
  add column if not exists buffer_after_minutes integer check (buffer_after_minutes is null or buffer_after_minutes between 0 and 240);

-- Staff count respects the plan's max_staff entitlement (data, not code).
create or replace function public._enforce_staff_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare v_limit integer; v_enabled boolean; v_count integer;
begin
  if not new.is_active then return new; end if;
  select f.limit_value, f.enabled into v_limit, v_enabled
    from public.subscriptions s join public.plan_features f on f.plan_id = s.plan_id and f.feature_key = 'max_staff'
   where s.business_id = new.business_id and s.status in ('active','trialing');
  if v_enabled is false then raise exception 'Your plan does not include staff members.'; end if;
  if v_limit is not null then
    select count(*) into v_count from public.staff_members where business_id = new.business_id and is_active and id is distinct from new.id;
    if v_count >= v_limit then raise exception 'Your plan allows % staff member(s). Upgrade to add more.', v_limit; end if;
  end if;
  return new;
end $$;
drop trigger if exists staff_limit on public.staff_members;
create trigger staff_limit before insert or update of is_active on public.staff_members for each row execute function public._enforce_staff_limit();

-- ───────────────────────── appointment columns + overlap constraint ─────────────────────────
alter table public.appointments
  add column if not exists reference text,
  add column if not exists staff_id uuid references public.staff_members(id) on delete set null,
  add column if not exists resource_key uuid,
  add column if not exists block_starts_at timestamptz,
  add column if not exists block_ends_at timestamptz,
  add column if not exists price_minor integer,
  add column if not exists deposit_minor integer not null default 0,
  add column if not exists paid_minor integer not null default 0,
  add column if not exists refund_due_minor integer not null default 0,
  add column if not exists payment_status text not null default 'none' check (payment_status in ('none','pending','paid','failed','refund_pending','refunded','forfeited')),
  add column if not exists hold_expires_at timestamptz,
  add column if not exists idempotency_key text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists rescheduled_count integer not null default 0;

update public.appointments set
  resource_key = coalesce(resource_key, coalesce(staff_id, business_id)),
  block_starts_at = coalesce(block_starts_at, starts_at),
  block_ends_at = coalesce(block_ends_at, ends_at),
  reference = coalesce(reference, 'HYG-' || upper(substr(md5(id::text), 1, 8)));
alter table public.appointments alter column resource_key set not null, alter column block_starts_at set not null, alter column block_ends_at set not null;
create unique index if not exists appointments_reference_key on public.appointments (reference);
create unique index if not exists appointments_idem_key on public.appointments (customer_user_id, idempotency_key) where idempotency_key is not null;
create index if not exists appointments_resource_idx on public.appointments (resource_key, starts_at);
create index if not exists appointments_customer_idx on public.appointments (customer_user_id, starts_at desc);

-- THE double-booking guarantee: no two live bookings may overlap on the same resource (staff member, or the
-- business itself when it has no staff), including their prep/cleanup buffers. Enforced by PostgreSQL itself.
alter table public.appointments drop constraint if exists appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (resource_key with =, tstzrange(block_starts_at, block_ends_at, '[)') with &&)
  where (status in ('pending_payment','confirmed'));

create table if not exists public.appointment_events (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  actor_id uuid references auth.users(id),
  event text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists appointment_events_idx on public.appointment_events (appointment_id, created_at);

alter table public.notifications add column if not exists appointment_id uuid references public.appointments(id) on delete set null;

-- ───────────────────────── payments ─────────────────────────
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  provider text not null default 'paymongo',
  provider_ref text,
  checkout_url text,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'PHP',
  status text not null default 'pending' check (status in ('pending','paid','failed','cancelled','expired','refund_pending','refunded')),
  method text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists payments_provider_ref_key on public.payments (provider, provider_ref) where provider_ref is not null;
create unique index if not exists payments_one_open_per_appointment on public.payments (appointment_id) where status in ('pending','paid');
create trigger payments_updated before update on public.payments for each row execute function public.set_updated_at();

-- Webhook idempotency ledger: a provider event id is processed at most once.
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  type text not null,
  payload jsonb,
  result text,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- ───────────────────────── RLS ─────────────────────────
alter table public.staff_members enable row level security;
alter table public.service_staff enable row level security;
alter table public.staff_schedules enable row level security;
alter table public.staff_breaks enable row level security;
alter table public.blocked_dates enable row level security;
alter table public.booking_settings enable row level security;
alter table public.appointment_events enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;

create policy staff_read on public.staff_members for select using (public.is_published_business(business_id) or public.is_business_member(business_id));
create policy staff_write on public.staff_members for all
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));
create policy service_staff_read on public.service_staff for select using (
  exists (select 1 from public.services s where s.id = service_id and (public.is_published_business(s.business_id) or public.is_business_member(s.business_id))));
create policy service_staff_write on public.service_staff for all
  using (exists (select 1 from public.services s where s.id = service_id and public.has_business_role(s.business_id, array['owner','manager']::public.business_role[])))
  with check (exists (select 1 from public.services s join public.staff_members m on m.id = staff_id and m.business_id = s.business_id
                       where s.id = service_id and public.has_business_role(s.business_id, array['owner','manager']::public.business_role[])));
create policy staff_schedules_member on public.staff_schedules for all
  using (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_business_role(m.business_id, array['owner','manager']::public.business_role[])))
  with check (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_business_role(m.business_id, array['owner','manager']::public.business_role[])));
create policy staff_breaks_member on public.staff_breaks for all
  using (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_business_role(m.business_id, array['owner','manager']::public.business_role[])))
  with check (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_business_role(m.business_id, array['owner','manager']::public.business_role[])));
create policy blocked_dates_member on public.blocked_dates for all
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));
create policy booking_settings_read on public.booking_settings for select using (public.is_published_business(business_id) or public.is_business_member(business_id));
create policy booking_settings_write on public.booking_settings for update
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));

-- Appointments are READ-ONLY for clients. Every change goes through the booking functions below.
drop policy if exists appointments_customer_read on public.appointments;
create policy appointments_customer_read on public.appointments for select using (customer_user_id = auth.uid());
create policy appointments_team_read on public.appointments for select using (
  public.has_business_role(business_id, array['owner','manager']::public.business_role[])
  or exists (select 1 from public.staff_members m where m.id = staff_id and m.user_id = auth.uid() and public.is_business_member(business_id)));
create policy appointment_events_read on public.appointment_events for select using (
  exists (select 1 from public.appointments a where a.id = appointment_id and (a.customer_user_id = auth.uid() or public.has_business_role(a.business_id, array['owner','manager']::public.business_role[]))));
create policy payments_read on public.payments for select using (
  exists (select 1 from public.appointments a where a.id = appointment_id and (a.customer_user_id = auth.uid() or public.has_business_role(a.business_id, array['owner','manager']::public.business_role[]))));
-- payments / payment_events: no write policies; written only by SECURITY DEFINER functions and the service role.
revoke all on public.payment_events from anon, authenticated;

-- Customer details are only for owners/managers and the assigned staff member.
create or replace function public.get_appointment_customers(p_business uuid)
returns table (appointment_id uuid, full_name text, phone text)
language sql stable security definer set search_path = public as $$
  select a.id, p.full_name, p.phone
    from public.appointments a join public.profiles p on p.id = a.customer_user_id
   where a.business_id = p_business
     and (public.has_business_role(p_business, array['owner','manager']::public.business_role[])
          or exists (select 1 from public.staff_members m where m.id = a.staff_id and m.user_id = auth.uid() and public.is_business_member(p_business)));
$$;

-- realtime: clients subscribe and RLS decides who receives what
do $$ begin
  alter publication supabase_realtime add table public.appointments;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null; end $$;

-- ───────────────────────── helpers ─────────────────────────
create or replace function public._new_reference() returns text language plpgsql as $$
declare v_ref text; v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    v_ref := 'HYG-' || (select string_agg(substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1), '') from generate_series(1, 6));
    exit when not exists (select 1 from public.appointments where reference = v_ref);
  end loop;
  return v_ref;
end $$;

create or replace function public._notify_user(p_user uuid, p_type text, p_title text, p_body text, p_appt uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, appointment_id) select p_user, p_type, p_title, p_body, p_appt where p_user is not null;
$$;
create or replace function public._notify_team(p_business uuid, p_staff uuid, p_type text, p_title text, p_body text, p_appt uuid, p_exclude uuid default null) returns void
language sql security definer set search_path = public as $$
  with u as (
    select m.user_id from public.business_members m where m.business_id = p_business and m.role in ('owner','manager')
    union
    select s.user_id from public.staff_members s where s.id = p_staff and s.user_id is not null)
  insert into public.notifications (user_id, type, title, body, appointment_id)
  select user_id, p_type, p_title, p_body, p_appt from u where user_id is not null and user_id is distinct from p_exclude;
$$;
create or replace function public._log_event(p_appt uuid, p_event text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into public.appointment_events (appointment_id, actor_id, event, details) values (p_appt, auth.uid(), p_event, coalesce(p_details, '{}'));
$$;

-- Release payment holds that ran out. Called under the resource lock before every availability/booking decision.
create or replace function public._sweep_holds(p_resource uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  with x as (
    update public.appointments set status = 'expired', payment_status = 'failed', hold_expires_at = null
     where resource_key = p_resource and status = 'pending_payment' and hold_expires_at is not null and hold_expires_at <= now()
    returning id)
  update public.payments set status = 'expired' where appointment_id in (select id from x) and status = 'pending';
end $$;

create or replace function public._eligible_staff(p_business uuid, p_service uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.id from public.staff_members m
   where m.business_id = p_business and m.is_active
     and (not exists (select 1 from public.service_staff ss where ss.service_id = p_service)
          or exists (select 1 from public.service_staff ss where ss.service_id = p_service and ss.staff_id = m.id))
   order by m.sort_order, m.display_name;
$$;

-- ───────────────────────── the availability engine ─────────────────────────
-- Returns NULL when the slot is bookable, otherwise a reason code. Used both to LIST slots and to VALIDATE a booking,
-- so what the customer sees and what the database accepts can never disagree.
create or replace function public._slot_reason(p_business uuid, p_service uuid, p_staff uuid, p_start timestamptz, p_ignore uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  s public.booking_settings; v public.services; tz text;
  v_end timestamptz; v_bs timestamptz; v_be timestamptz; v_local timestamp; v_local_end timestamp;
  v_wd int; v_from time; v_to time; v_resource uuid; v_off boolean; v_mins int;
begin
  select * into s from public.booking_settings where business_id = p_business;
  if not found then return 'not_configured'; end if;
  select * into v from public.services where id = p_service and business_id = p_business and is_active;
  if not found then return 'invalid_service'; end if;
  select coalesce(timezone, 'Asia/Manila') into tz from public.businesses where id = p_business;

  v_end := p_start + make_interval(mins => v.duration_minutes);
  v_bs := p_start - make_interval(mins => coalesce(v.buffer_before_minutes, s.default_buffer_before_minutes));
  v_be := v_end + make_interval(mins => coalesce(v.buffer_after_minutes, s.default_buffer_after_minutes));

  if p_start < now() + make_interval(mins => s.min_notice_minutes) then return 'too_soon'; end if;
  if p_start > now() + make_interval(days => s.max_advance_days) then return 'too_far'; end if;

  v_local := p_start at time zone tz;  v_local_end := v_end at time zone tz;
  v_mins := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;
  if v_mins % s.slot_interval_minutes <> 0 or extract(second from v_local) <> 0 then return 'not_aligned'; end if;
  if v_local_end::date <> v_local::date then return 'outside_hours'; end if;
  v_wd := extract(dow from v_local)::int;

  -- staff validity
  if p_staff is not null then
    if not exists (select 1 from public._eligible_staff(p_business, p_service) e where e = p_staff) then return 'staff_not_eligible'; end if;
  elsif exists (select 1 from public.staff_members where business_id = p_business and is_active) then
    return 'staff_required';
  end if;
  v_resource := coalesce(p_staff, p_business);

  -- business opening hours (when configured)
  if exists (select 1 from public.business_hours where business_id = p_business) then
    select h.opens, h.closes, h.is_closed into v_from, v_to, v_off from public.business_hours h where h.business_id = p_business and h.weekday = v_wd;
    if not found or v_off or v_local::time < v_from or v_local_end::time > v_to then return 'outside_hours'; end if;
  end if;
  -- staff schedule (when the person has one)
  if p_staff is not null and exists (select 1 from public.staff_schedules where staff_id = p_staff) then
    select c.opens, c.closes, c.is_off into v_from, v_to, v_off from public.staff_schedules c where c.staff_id = p_staff and c.weekday = v_wd;
    if not found or v_off or v_local::time < v_from or v_local_end::time > v_to then return 'outside_hours'; end if;
  end if;
  -- breaks
  if p_staff is not null and exists (select 1 from public.staff_breaks b where b.staff_id = p_staff and b.weekday = v_wd and b.starts < v_local_end::time and b.ends > v_local::time) then
    return 'break';
  end if;
  -- blocked dates / holidays / time off
  if exists (select 1 from public.blocked_dates d where d.business_id = p_business and (d.staff_id is null or d.staff_id = p_staff)
               and tstzrange(d.starts_at, d.ends_at, '[)') && tstzrange(p_start, v_end, '[)')) then
    return 'blocked';
  end if;
  -- existing live bookings (confirmed, or payment hold still running) including buffers
  if exists (select 1 from public.appointments a where a.resource_key = v_resource and a.id is distinct from p_ignore
               and (a.status = 'confirmed' or (a.status = 'pending_payment' and a.hold_expires_at > now()))
               and tstzrange(a.block_starts_at, a.block_ends_at, '[)') && tstzrange(v_bs, v_be, '[)')) then
    return 'conflict';
  end if;
  return null;
end $$;

create or replace function public._business_bookable(p_business uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from public.businesses b where b.id = p_business and b.is_published and b.status = 'active') then 'business_unavailable'
    when exists (select 1 from public.booking_settings s where s.business_id = p_business and (s.bookings_paused)) then 'bookings_paused'
    when exists (select 1 from public.booking_settings s where s.business_id = p_business and not s.instant_booking_enabled) then 'instant_booking_disabled'
    else null end;
$$;

-- Bookable start times for a date, one row per (time, professional).
create or replace function public.get_available_slots(p_business uuid, p_service uuid, p_date date, p_staff uuid default null)
returns table (slot_start timestamptz, staff_id uuid, staff_name text)
language plpgsql security definer set search_path = public as $$
declare s public.booking_settings; tz text; cand uuid; m int; v_start timestamptz; v_has_staff boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if public._business_bookable(p_business) is not null then return; end if;
  select * into s from public.booking_settings where business_id = p_business;
  select coalesce(timezone, 'Asia/Manila') into tz from public.businesses where id = p_business;
  v_has_staff := exists (select 1 from public.staff_members where business_id = p_business and is_active);

  for cand in
    select x from (
      select p_staff as x where p_staff is not null
      union all
      select e from public._eligible_staff(p_business, p_service) e where p_staff is null
      union all
      select null::uuid where p_staff is null and not v_has_staff) c
  loop
    perform public._sweep_holds(coalesce(cand, p_business));
    for m in select g from generate_series(0, 1439, s.slot_interval_minutes) g loop
      v_start := (p_date + make_interval(mins => m)) at time zone tz;
      if public._slot_reason(p_business, p_service, cand, v_start) is null then
        slot_start := v_start; staff_id := cand;
        staff_name := (select display_name from public.staff_members where id = cand);
        return next;
      end if;
    end loop;
  end loop;
end $$;

create or replace function public._alternatives(p_business uuid, p_service uuid, p_staff uuid, p_start timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tz text := coalesce((select timezone from public.businesses where id = p_business), 'Asia/Manila'); d date; out jsonb;
begin
  d := (p_start at time zone tz)::date;
  select coalesce(jsonb_agg(jsonb_build_object('slot_start', z.slot_start, 'staff_id', z.staff_id, 'staff_name', z.staff_name) order by z.dist), '[]'::jsonb)
    into out
    from (select t.slot_start, t.staff_id, t.staff_name, abs(extract(epoch from t.slot_start - p_start)) as dist
            from (select * from public.get_available_slots(p_business, p_service, d, p_staff)
                  union all select * from public.get_available_slots(p_business, p_service, d + 1, p_staff)) t
           where t.slot_start <> p_start
           order by dist limit 6) z;
  return out;
end $$;

-- ───────────────────────── JSON shape returned to clients ─────────────────────────
create or replace function public._booking_json(a public.appointments) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true, 'appointment_id', a.id, 'reference', a.reference, 'status', a.status,
    'starts_at', a.starts_at, 'ends_at', a.ends_at, 'staff_id', a.staff_id, 'payment_status', a.payment_status,
    'requires_payment', a.status = 'pending_payment', 'amount_due_minor', case when a.status = 'pending_payment' then a.deposit_minor else 0 end,
    'hold_expires_at', a.hold_expires_at,
    'payment_id', (select p.id from public.payments p where p.appointment_id = a.id and p.status in ('pending','paid') limit 1));
$$;

-- ───────────────────────── create a booking (the only way one comes into existence) ─────────────────────────
create or replace function public.create_booking(p_business uuid, p_service uuid, p_staff uuid, p_start timestamptz, p_idempotency_key text, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); s public.booking_settings; v public.services; a public.appointments; cand uuid; chosen uuid; picked boolean := false;
  reason text; first_reason text; resource uuid; dep int := 0; v_bs timestamptz; v_be timestamptz; v_end timestamptz; r text; biz_name text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 8 then raise exception 'idempotency key required'; end if;

  select * into a from public.appointments where customer_user_id = uid and idempotency_key = p_idempotency_key;
  if found then return public._booking_json(a); end if;          -- a retry of the same request never books twice

  r := public._business_bookable(p_business);
  if r is not null then return jsonb_build_object('ok', false, 'reason', r); end if;
  select * into s from public.booking_settings where business_id = p_business;
  select * into v from public.services where id = p_service and business_id = p_business and is_active;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_service'); end if;

  -- candidate professionals: the chosen one, else any eligible one (least busy that day first), else the business itself
  for cand in
    select x from (
      select p_staff as x, 0 as o, '' as n where p_staff is not null
      union all
      select e, 1, (select display_name from public.staff_members where id = e) from public._eligible_staff(p_business, p_service) e where p_staff is null
      union all
      select null::uuid, 2, '' where p_staff is null and not exists (select 1 from public.staff_members where business_id = p_business and is_active)) c
    order by o, (select count(*) from public.appointments q where q.resource_key = coalesce(c.x, p_business) and q.status in ('confirmed','pending_payment')
                  and q.starts_at::date = p_start::date), n
  loop
    resource := coalesce(cand, p_business);
    -- serialize every decision about this resource; the exclusion constraint below is the final backstop
    perform pg_advisory_xact_lock(hashtextextended(resource::text, 8));
    perform public._sweep_holds(resource);
    reason := public._slot_reason(p_business, p_service, cand, p_start);
    first_reason := coalesce(first_reason, reason);
    if reason is null then chosen := cand; picked := true; exit; end if;
  end loop;

  if not picked then
    return jsonb_build_object('ok', false, 'reason', coalesce(first_reason, 'no_staff'), 'alternatives', public._alternatives(p_business, p_service, p_staff, p_start));
  end if;

  v_end := p_start + make_interval(mins => v.duration_minutes);
  v_bs := p_start - make_interval(mins => coalesce(v.buffer_before_minutes, s.default_buffer_before_minutes));
  v_be := v_end + make_interval(mins => coalesce(v.buffer_after_minutes, s.default_buffer_after_minutes));

  if v.price_minor > 0 then
    dep := case s.deposit_type when 'none' then 0 when 'full' then v.price_minor
             when 'fixed' then least(s.deposit_value, v.price_minor)
             when 'percentage' then round(v.price_minor * s.deposit_value / 100.0)::int end;
  end if;

  begin
    insert into public.appointments (business_id, service_id, customer_user_id, staff_id, resource_key, starts_at, ends_at, block_starts_at, block_ends_at,
        status, price_minor, deposit_minor, payment_status, hold_expires_at, idempotency_key, reference, notes)
    values (p_business, p_service, uid, chosen, coalesce(chosen, p_business), p_start, v_end, v_bs, v_be,
        case when dep > 0 then 'pending_payment' else 'confirmed' end::public.booking_status, v.price_minor, dep,
        case when dep > 0 then 'pending' else 'none' end, case when dep > 0 then now() + make_interval(mins => s.hold_minutes) end,
        p_idempotency_key, public._new_reference(), p_notes)
    returning * into a;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'reason', 'conflict', 'alternatives', public._alternatives(p_business, p_service, p_staff, p_start));
    when unique_violation then
      select * into a from public.appointments where customer_user_id = uid and idempotency_key = p_idempotency_key;
      if found then return public._booking_json(a); end if;
      raise;
  end;

  if dep > 0 then
    insert into public.payments (appointment_id, amount_minor) values (a.id, dep);
  end if;
  perform public._log_event(a.id, case when dep > 0 then 'created_pending_payment' else 'confirmed' end, jsonb_build_object('staff_id', chosen));

  select name into biz_name from public.businesses where id = p_business;
  if a.status = 'confirmed' then
    perform public._notify_user(uid, 'booking_confirmed', 'Your appointment is confirmed!', v.name || ' at ' || biz_name || ' · ref ' || a.reference, a.id);
    perform public._notify_team(p_business, chosen, 'booking_new', 'New booking', v.name || ' · ref ' || a.reference, a.id, uid);
  end if;
  return public._booking_json(a);
end $$;

-- ───────────────────────── payment events (service role only; called by the verified webhook) ─────────────────────────
create or replace function public.apply_payment_event(p_provider text, p_event_id text, p_type text, p_payment_id uuid, p_provider_ref text, p_amount_minor integer, p_method text, p_payload jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare ev uuid; pay public.payments; a public.appointments; v_name text; why text;
begin
  insert into public.payment_events (provider, event_id, type, payload) values (p_provider, p_event_id, p_type, p_payload)
    on conflict (provider, event_id) do nothing returning id into ev;
  if ev is null then return 'duplicate_event'; end if;

  select * into pay from public.payments where id = p_payment_id or (provider = p_provider and provider_ref is not null and provider_ref = p_provider_ref) order by (id = p_payment_id) desc limit 1;
  if not found then update public.payment_events set result = 'unknown_payment' where id = ev; return 'unknown_payment'; end if;
  select * into a from public.appointments where id = pay.appointment_id for update;
  perform pg_advisory_xact_lock(hashtextextended(a.resource_key::text, 8));

  if p_type = 'paid' then
    if pay.status = 'paid' then update public.payment_events set result = 'already_paid' where id = ev; return 'already_paid'; end if;
    if p_amount_minor is distinct from pay.amount_minor then
      update public.payment_events set result = 'amount_mismatch' where id = ev; return 'amount_mismatch';     -- never confirm on a wrong amount
    end if;
    update public.payments set status = 'paid', paid_at = now(), method = coalesce(p_method, method) where id = pay.id;

    if a.status = 'expired' then
      -- paid after the hold lapsed: honour the booking only if the slot is still genuinely free
      why := public._slot_reason(a.business_id, a.service_id, a.staff_id, a.starts_at, a.id);
      if why is null then
        begin
          update public.appointments set status = 'confirmed', payment_status = 'paid', paid_minor = p_amount_minor, hold_expires_at = null where id = a.id returning * into a;
        exception when exclusion_violation then why := 'conflict'; end;
      end if;
      if a.status <> 'confirmed' then
        update public.payments set status = 'refund_pending' where id = pay.id;
        update public.appointments set payment_status = 'refund_pending', refund_due_minor = p_amount_minor where id = a.id;
        perform public._notify_user(a.customer_user_id, 'payment_refund', 'Payment received after your hold expired', 'That time was no longer available, so your payment will be refunded.', a.id);
        update public.payment_events set result = 'refund_slot_taken' where id = ev;
        return 'refund_slot_taken';
      end if;
    elsif a.status = 'pending_payment' then
      update public.appointments set status = 'confirmed', payment_status = 'paid', paid_minor = p_amount_minor, hold_expires_at = null where id = a.id returning * into a;
    else
      -- cancelled etc. while the payment was in flight → refund
      update public.payments set status = 'refund_pending' where id = pay.id;
      update public.appointments set payment_status = 'refund_pending', refund_due_minor = p_amount_minor where id = a.id;
      update public.payment_events set result = 'refund_not_active' where id = ev;
      return 'refund_not_active';
    end if;

    select s.name into v_name from public.services s where s.id = a.service_id;
    perform public._log_event(a.id, 'payment_confirmed', jsonb_build_object('amount_minor', p_amount_minor));
    perform public._notify_user(a.customer_user_id, 'booking_confirmed', 'Your appointment is confirmed!', coalesce(v_name, 'Appointment') || ' · ref ' || a.reference || ' · deposit received', a.id);
    perform public._notify_team(a.business_id, a.staff_id, 'booking_new', 'New booking', coalesce(v_name, 'Appointment') || ' · ref ' || a.reference || ' · deposit paid', a.id, a.customer_user_id);
    update public.payment_events set result = 'confirmed' where id = ev;
    return 'confirmed';

  elsif p_type = 'failed' then
    -- the checkout session stays open for retries until the hold expires, so the payment row stays 'pending'
    update public.appointments set payment_status = 'failed' where id = a.id and status = 'pending_payment';
    perform public._notify_user(a.customer_user_id, 'payment_failed', 'Payment failed', 'Your payment didn''t go through. You can try again before your hold expires.', a.id);
    update public.payment_events set result = 'failed' where id = ev; return 'failed';

  elsif p_type in ('cancelled','expired') then
    if pay.status in ('pending','failed') then update public.payments set status = p_type where id = pay.id; end if;
    if a.status = 'pending_payment' then
      update public.appointments set status = 'expired', payment_status = 'failed', hold_expires_at = null where id = a.id;   -- slot released immediately
      perform public._notify_user(a.customer_user_id, 'booking_expired', 'Booking released', 'Your payment was not completed, so the time slot was released.', a.id);
    end if;
    update public.payment_events set result = p_type where id = ev; return p_type;

  elsif p_type = 'refunded' then
    update public.payments set status = 'refunded' where id = pay.id;
    update public.appointments set payment_status = 'refunded', refund_due_minor = 0,
        status = case when status in ('cancelled_by_customer','cancelled_by_business','expired') then 'refunded' else status end where id = a.id;
    perform public._notify_user(a.customer_user_id, 'payment_refunded', 'Refund issued', 'Your payment for ' || a.reference || ' has been refunded.', a.id);
    update public.payment_events set result = 'refunded' where id = ev; return 'refunded';
  end if;

  update public.payment_events set result = 'ignored' where id = ev;
  return 'ignored';
end $$;

create or replace function public.attach_payment_checkout(p_payment_id uuid, p_provider_ref text, p_checkout_url text) returns void
language sql security definer set search_path = public as $$
  update public.payments set provider_ref = p_provider_ref, checkout_url = p_checkout_url where id = p_payment_id and status = 'pending';
$$;

-- ───────────────────────── cancel ─────────────────────────
create or replace function public.cancel_booking(p_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); a public.appointments; s public.booking_settings; by_customer boolean; by_team boolean;
  refund int := 0; pay_state text; late boolean; new_status public.booking_status;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_id for update;
  if not found then raise exception 'booking not found'; end if;
  by_customer := a.customer_user_id = uid;
  by_team := public.has_business_role(a.business_id, array['owner','manager']::public.business_role[])
             or exists (select 1 from public.staff_members m where m.id = a.staff_id and m.user_id = uid and public.is_business_member(a.business_id));
  if not by_customer and not by_team then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment','confirmed') then raise exception 'This booking can no longer be cancelled.'; end if;
  select * into s from public.booking_settings where business_id = a.business_id;

  if by_customer and not by_team then
    if a.status = 'confirmed' and not s.allow_customer_cancellation then raise exception 'This business does not allow online cancellation. Please contact them.'; end if;
    new_status := 'cancelled_by_customer';
    late := a.starts_at - make_interval(hours => s.cancellation_window_hours) < now();
    if a.paid_minor > 0 then
      if (late and s.late_cancel_refund = 'full') or (not late and s.early_cancel_refund = 'full') then refund := a.paid_minor; pay_state := 'refund_pending';
      else pay_state := 'forfeited'; end if;
    else pay_state := case when a.payment_status = 'pending' then 'failed' else a.payment_status end; end if;
  else
    new_status := 'cancelled_by_business';
    if a.paid_minor > 0 then refund := a.paid_minor; pay_state := 'refund_pending'; else pay_state := case when a.payment_status = 'pending' then 'failed' else a.payment_status end; end if;
  end if;

  update public.appointments set status = new_status, cancelled_at = now(), cancel_reason = p_reason, payment_status = pay_state,
      refund_due_minor = refund, hold_expires_at = null where id = a.id returning * into a;      -- the slot is free again immediately
  update public.payments set status = case when refund > 0 then 'refund_pending' when status = 'pending' then 'cancelled' else status end where appointment_id = a.id and status in ('pending','paid');
  perform public._log_event(a.id, 'cancelled', jsonb_build_object('by', case when new_status = 'cancelled_by_customer' then 'customer' else 'business' end, 'refund_minor', refund, 'reason', p_reason));

  if new_status = 'cancelled_by_customer' then
    perform public._notify_team(a.business_id, a.staff_id, 'booking_cancelled', 'Booking cancelled by customer', 'Ref ' || a.reference, a.id, uid);
    perform public._notify_user(a.customer_user_id, 'booking_cancelled', 'Booking cancelled', 'Ref ' || a.reference || case when refund > 0 then ' · refund of the deposit is on its way' when pay_state = 'forfeited' then ' · deposit is non-refundable under the cancellation policy' else '' end, a.id);
  else
    perform public._notify_user(a.customer_user_id, 'booking_cancelled', 'Your booking was cancelled by the business', 'Ref ' || a.reference || case when refund > 0 then ' · your deposit will be refunded in full' else '' end, a.id);
    perform public._notify_team(a.business_id, a.staff_id, 'booking_cancelled', 'Booking cancelled', 'Ref ' || a.reference, a.id, uid);
  end if;
  return jsonb_build_object('ok', true, 'status', a.status, 'refund_due_minor', refund, 'payment_status', a.payment_status);
end $$;

-- ───────────────────────── reschedule (atomic: the old slot is kept unless the new one is secured) ─────────────────────────
create or replace function public.reschedule_booking(p_id uuid, p_new_start timestamptz, p_new_staff uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); a public.appointments; s public.booking_settings; v public.services; by_team boolean; new_staff uuid; reason text;
  old_res uuid; new_res uuid; v_end timestamptz; v_bs timestamptz; v_be timestamptz; cand uuid; picked boolean := false; first_reason text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_id for update;
  if not found then raise exception 'booking not found'; end if;
  by_team := public.has_business_role(a.business_id, array['owner','manager']::public.business_role[]);
  if a.customer_user_id <> uid and not by_team then raise exception 'forbidden'; end if;
  if a.status <> 'confirmed' then raise exception 'Only confirmed bookings can be rescheduled.'; end if;
  select * into s from public.booking_settings where business_id = a.business_id;
  if not by_team then
    if not s.allow_customer_reschedule then raise exception 'This business does not allow online rescheduling. Please contact them.'; end if;
    if a.starts_at - make_interval(hours => s.reschedule_window_hours) < now() then raise exception 'It is too close to your appointment to reschedule online.'; end if;
  end if;
  select * into v from public.services where id = a.service_id;
  if not found then raise exception 'The service is no longer offered.'; end if;

  old_res := a.resource_key;
  -- candidates: requested professional, else keep the current one, else any eligible one
  for cand in
    select x from (select coalesce(p_new_staff, a.staff_id) as x, 0 as o where coalesce(p_new_staff, a.staff_id) is not null
                   union all select e, 1 from public._eligible_staff(a.business_id, a.service_id) e where p_new_staff is null and a.staff_id is not null
                   union all select null::uuid, 0 where coalesce(p_new_staff, a.staff_id) is null) c order by o
  loop
    new_res := coalesce(cand, a.business_id);
    -- lock both resources in a stable order so two concurrent reschedules can't deadlock
    perform pg_advisory_xact_lock(hashtextextended(least(old_res::text, new_res::text), 8));
    if old_res::text <> new_res::text then perform pg_advisory_xact_lock(hashtextextended(greatest(old_res::text, new_res::text), 8)); end if;
    perform public._sweep_holds(new_res);
    reason := public._slot_reason(a.business_id, a.service_id, cand, p_new_start, a.id);
    first_reason := coalesce(first_reason, reason);
    if reason is null then new_staff := cand; picked := true; exit; end if;
  end loop;
  if not picked then
    return jsonb_build_object('ok', false, 'reason', coalesce(first_reason, 'conflict'), 'alternatives', public._alternatives(a.business_id, a.service_id, coalesce(p_new_staff, a.staff_id), p_new_start));
  end if;

  v_end := p_new_start + make_interval(mins => v.duration_minutes);
  v_bs := p_new_start - make_interval(mins => coalesce(v.buffer_before_minutes, s.default_buffer_before_minutes));
  v_be := v_end + make_interval(mins => coalesce(v.buffer_after_minutes, s.default_buffer_after_minutes));
  begin
    update public.appointments set starts_at = p_new_start, ends_at = v_end, block_starts_at = v_bs, block_ends_at = v_be,
        staff_id = new_staff, resource_key = coalesce(new_staff, a.business_id), rescheduled_count = rescheduled_count + 1 where id = a.id returning * into a;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'reason', 'conflict', 'alternatives', public._alternatives(a.business_id, a.service_id, coalesce(p_new_staff, a.staff_id), p_new_start));
  end;
  perform public._log_event(a.id, 'rescheduled', jsonb_build_object('to', p_new_start, 'staff_id', new_staff));
  perform public._notify_team(a.business_id, a.staff_id, 'booking_rescheduled', 'Booking rescheduled', 'Ref ' || a.reference, a.id, uid);
  perform public._notify_user(a.customer_user_id, 'booking_rescheduled', 'Your appointment was rescheduled', 'Ref ' || a.reference, a.id);
  return public._booking_json(a);
end $$;

-- ───────────────────────── business-side status changes (no approval step; just outcomes) ─────────────────────────
create or replace function public.set_booking_outcome(p_id uuid, p_outcome text) returns void language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_id for update;
  if not found then raise exception 'booking not found'; end if;
  if not (public.has_business_role(a.business_id, array['owner','manager']::public.business_role[])
          or exists (select 1 from public.staff_members m where m.id = a.staff_id and m.user_id = auth.uid() and public.is_business_member(a.business_id))) then raise exception 'forbidden'; end if;
  if p_outcome not in ('completed','no_show') then raise exception 'invalid outcome'; end if;
  if a.status <> 'confirmed' then raise exception 'Only confirmed bookings can be marked % .', p_outcome; end if;
  if a.starts_at > now() then raise exception 'This appointment has not started yet.'; end if;
  update public.appointments set status = p_outcome::public.booking_status where id = a.id;
  perform public._log_event(a.id, p_outcome);
end $$;

-- ───────────────────────── grants ─────────────────────────
do $$ declare f text; begin
  foreach f in array array[
    '_slot_reason(uuid,uuid,uuid,timestamptz,uuid)','_business_bookable(uuid)','_alternatives(uuid,uuid,uuid,timestamptz)','_booking_json(public.appointments)',
    '_sweep_holds(uuid)','_eligible_staff(uuid,uuid)','_new_reference()','_notify_user(uuid,text,text,text,uuid)',
    '_notify_team(uuid,uuid,text,text,text,uuid,uuid)','_log_event(uuid,text,jsonb)','_create_booking_settings()','_enforce_staff_limit()']
  loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;

  foreach f in array array['get_available_slots(uuid,uuid,date,uuid)','create_booking(uuid,uuid,uuid,timestamptz,text,text)','cancel_booking(uuid,text)',
                           'reschedule_booking(uuid,timestamptz,uuid)','set_booking_outcome(uuid,text)','get_appointment_customers(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;

  -- payment functions: callable ONLY with the service role key (held by our server, never by the app)
  foreach f in array array['apply_payment_event(text,text,text,uuid,text,integer,text,jsonb)','attach_payment_checkout(uuid,text,text)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
