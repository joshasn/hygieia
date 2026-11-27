-- HYGIEIA — Multi-staff workspaces, individual accounts, permissions, invitations, time off.
-- Requires migrations 0001–0008 (0008 = instant booking, staff_members, schedules, blocked dates).
--
-- Model: a PERSON is a business_member (role + extra permissions, one row per business, so one account can belong to
-- many businesses). A PROFESSIONAL is a staff_members row (bookable calendar) linked to that person via user_id.
-- Access is revoked by deleting the business_members row; the staff_members row is kept (deactivated), so
-- appointment history is never lost. All privilege changes go through functions that check the caller's authority.

-- ───────────────────────── permissions ─────────────────────────
alter table public.business_members add column if not exists permissions text[] not null default '{}';

create or replace function public._grantable_permissions() returns text[] language sql immutable as $$
  select array['view_all_appointments','manage_appointments','cancel_bookings','manage_staff_schedules','approve_time_off',
               'view_customer_contact','view_operational_analytics','view_financials','manage_services','manage_portfolio',
               'manage_business_settings','manage_staff','mark_appointments'];
$$;
-- Defaults per role. Owner implicitly has everything (including billing and ownership, which are NEVER grantable).
create or replace function public._role_permissions(r public.business_role) returns text[] language sql immutable as $$
  select case r
    when 'manager' then array['view_all_appointments','manage_appointments','cancel_bookings','manage_staff_schedules','approve_time_off',
                              'view_customer_contact','view_operational_analytics','mark_appointments']
    when 'staff'   then array['mark_appointments']
    else '{}'::text[] end;
$$;
alter table public.business_members drop constraint if exists business_members_permissions_valid;
alter table public.business_members add constraint business_members_permissions_valid check (permissions <@ public._grantable_permissions());

create or replace function public.has_perm(b uuid, p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.business_members m join public.businesses z on z.id = m.business_id
     where m.business_id = b and m.user_id = auth.uid() and z.status = 'active'
       and (m.role = 'owner'
            or (p not in ('manage_billing','manage_ownership') and (p = any(m.permissions) or p = any(public._role_permissions(m.role))))));
$$;

-- The caller's staff profile (bookable calendar) in a business, if any.
create or replace function public._my_staff_id(b uuid) returns uuid language sql stable security definer set search_path = public as $$
  select sm.id from public.staff_members sm
   where sm.business_id = b and sm.user_id = auth.uid() and sm.is_active
     and exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
                  where m.business_id = b and m.user_id = auth.uid() and z.status = 'active')
   limit 1;
$$;

-- Everything the app needs to pick the right experience (owner / manager / staff) per workspace.
create or replace function public.my_workspaces()
returns table (business_id uuid, name text, slug text, status text, is_published boolean, role public.business_role, permissions text[], staff_id uuid)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.slug::text, b.status, b.is_published, m.role,
         case when m.role = 'owner' then public._grantable_permissions() || array['manage_billing','manage_ownership']
              else (select coalesce(array_agg(distinct x), '{}') from unnest(m.permissions || public._role_permissions(m.role)) x) end,
         (select sm.id from public.staff_members sm where sm.business_id = b.id and sm.user_id = m.user_id and sm.is_active limit 1)
    from public.business_members m join public.businesses b on b.id = m.business_id
   where m.user_id = auth.uid() order by b.name;
$$;

-- ───────────────────────── new columns / tables ─────────────────────────
alter table public.staff_members add column if not exists removed_at timestamptz;
alter table public.booking_settings add column if not exists require_service_assignment boolean not null default false;
alter table public.appointments add column if not exists arrived_at timestamptz, add column if not exists started_at timestamptz, add column if not exists reminder_sent_at timestamptz;
alter table public.notifications add column if not exists business_id uuid references public.businesses(id) on delete cascade;

create table if not exists public.staff_profiles (
  staff_id uuid primary key references public.staff_members(id) on delete cascade,
  bio text check (bio is null or length(bio) <= 1000),
  specialties text[] not null default '{}',
  photo_url text,
  updated_at timestamptz not null default now()
);
create trigger staff_profiles_updated before update on public.staff_profiles for each row execute function public.set_updated_at();

create table if not exists public.staff_time_off_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create index if not exists time_off_business_idx on public.staff_time_off_requests (business_id, status, starts_at);
alter table public.blocked_dates add column if not exists time_off_request_id uuid references public.staff_time_off_requests(id) on delete cascade;

create table if not exists public.appointment_internal_notes (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now()
);
create table if not exists public.appointment_change_requests (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  kind text not null check (kind in ('reschedule','reassign','cancel','other')),
  message text not null check (length(btrim(message)) > 0),
  status text not null default 'open' check (status in ('open','resolved')),
  resolved_by uuid references auth.users(id), resolved_at timestamptz, resolution_note text,
  created_at timestamptz not null default now()
);

alter table public.business_invitations
  add column if not exists invitee_name text, add column if not exists invitee_phone text,
  add column if not exists permissions text[] not null default '{}',
  add column if not exists staff_member_id uuid references public.staff_members(id) on delete set null;
create unique index if not exists invitations_one_pending on public.business_invitations (business_id, email) where status = 'pending';

-- notifications always carry the business they belong to (derived from the appointment when not given)
create or replace function public._notifications_fill_business() returns trigger language plpgsql as $$
begin
  if new.business_id is null and new.appointment_id is not null then
    select business_id into new.business_id from public.appointments where id = new.appointment_id;
  end if;
  return new;
end $$;
drop trigger if exists notifications_fill_business on public.notifications;
create trigger notifications_fill_business before insert on public.notifications for each row execute function public._notifications_fill_business();

-- ───────────────────────── RLS: replace role-based rules with permission-based ones ─────────────────────────
alter table public.staff_profiles enable row level security;
alter table public.staff_time_off_requests enable row level security;
alter table public.appointment_internal_notes enable row level security;
alter table public.appointment_change_requests enable row level security;

-- billing is owner-only
drop policy if exists subscriptions_read on public.subscriptions;
create policy subscriptions_read on public.subscriptions for select using (public.has_business_role(business_id, array['owner']::public.business_role[]));
drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select using (
  exists (select 1 from public.appointments a where a.id = appointment_id and (a.customer_user_id = auth.uid() or public.has_perm(a.business_id, 'view_financials'))));

-- members can only see their own membership; people with staff-management rights see the team
drop policy if exists members_read on public.business_members;
create policy members_read on public.business_members for select using (
  user_id = auth.uid() or public.has_perm(business_id, 'manage_staff') or public.has_business_role(business_id, array['owner','manager']::public.business_role[]) or public.is_admin());
-- no direct changes to memberships: roles/permissions/removal go through the functions below
drop policy if exists members_update on public.business_members;
drop policy if exists members_delete on public.business_members;

drop policy if exists invitations_read on public.business_invitations;
create policy invitations_read on public.business_invitations for select using (
  public.has_perm(business_id, 'manage_staff') or email = (auth.jwt() ->> 'email')::citext);

-- business content
drop policy if exists services_write on public.services;
create policy services_write on public.services for all using (public.has_perm(business_id, 'manage_services')) with check (public.has_perm(business_id, 'manage_services'));
do $$ declare t text; begin
  foreach t in array array['portfolios','inspiration_categories','inspiration_styles','inspiration_media'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all using (public.has_perm(business_id, ''manage_portfolio'')) with check (public.has_perm(business_id, ''manage_portfolio''))', t || '_write', t);
  end loop;
end $$;
drop policy if exists businesses_update on public.businesses;
create policy businesses_update on public.businesses for update using (public.has_perm(id, 'manage_business_settings')) with check (public.has_perm(id, 'manage_business_settings'));
drop policy if exists business_hours_write on public.business_hours;
create policy business_hours_write on public.business_hours for all using (public.has_perm(business_id, 'manage_business_settings')) with check (public.has_perm(business_id, 'manage_business_settings'));
drop policy if exists booking_settings_write on public.booking_settings;
create policy booking_settings_write on public.booking_settings for update using (public.has_perm(business_id, 'manage_business_settings')) with check (public.has_perm(business_id, 'manage_business_settings'));
drop policy if exists category_links_write on public.business_category_links;
create policy category_links_write on public.business_category_links for all using (public.has_perm(business_id, 'manage_business_settings')) with check (public.has_perm(business_id, 'manage_business_settings'));

-- staff, schedules, time off
drop policy if exists staff_write on public.staff_members;
create policy staff_write on public.staff_members for all using (public.has_perm(business_id, 'manage_staff')) with check (public.has_perm(business_id, 'manage_staff'));
drop policy if exists service_staff_write on public.service_staff;
create policy service_staff_write on public.service_staff for all
  using (exists (select 1 from public.services s where s.id = service_id and public.has_perm(s.business_id, 'manage_staff_schedules')))
  with check (exists (select 1 from public.services s join public.staff_members m on m.id = staff_id and m.business_id = s.business_id where s.id = service_id and public.has_perm(s.business_id, 'manage_staff_schedules')));
drop policy if exists staff_schedules_member on public.staff_schedules;
create policy staff_schedules_member on public.staff_schedules for all
  using (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_perm(m.business_id, 'manage_staff_schedules')))
  with check (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_perm(m.business_id, 'manage_staff_schedules')));
create policy staff_schedules_own on public.staff_schedules for select using (exists (select 1 from public.staff_members m where m.id = staff_id and m.user_id = auth.uid() and public.is_business_member(m.business_id)));
drop policy if exists staff_breaks_member on public.staff_breaks;
create policy staff_breaks_member on public.staff_breaks for all
  using (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_perm(m.business_id, 'manage_staff_schedules')))
  with check (exists (select 1 from public.staff_members m where m.id = staff_id and public.has_perm(m.business_id, 'manage_staff_schedules')));
create policy staff_breaks_own on public.staff_breaks for select using (exists (select 1 from public.staff_members m where m.id = staff_id and m.user_id = auth.uid() and public.is_business_member(m.business_id)));
drop policy if exists blocked_dates_member on public.blocked_dates;
create policy blocked_dates_manage on public.blocked_dates for all
  using (public.has_perm(business_id, 'manage_business_settings') or public.has_perm(business_id, 'manage_staff_schedules'))
  with check (public.has_perm(business_id, 'manage_business_settings') or public.has_perm(business_id, 'manage_staff_schedules'));
-- everyone on the team sees business-wide closures and their OWN days off — not colleagues'
create policy blocked_dates_team_read on public.blocked_dates for select using (
  public.is_business_member(business_id) and (staff_id is null or staff_id = public._my_staff_id(business_id)));

create policy staff_profiles_read on public.staff_profiles for select using (
  exists (select 1 from public.staff_members m where m.id = staff_id and (public.is_published_business(m.business_id) or public.is_business_member(m.business_id))));
create policy staff_profiles_write on public.staff_profiles for all
  using (exists (select 1 from public.staff_members m where m.id = staff_id and (m.user_id = auth.uid() and public.is_business_member(m.business_id) or public.has_perm(m.business_id, 'manage_staff'))))
  with check (exists (select 1 from public.staff_members m where m.id = staff_id and (m.user_id = auth.uid() and public.is_business_member(m.business_id) or public.has_perm(m.business_id, 'manage_staff'))));

create policy time_off_read on public.staff_time_off_requests for select using (
  public.has_perm(business_id, 'approve_time_off') or public.has_perm(business_id, 'manage_staff_schedules') or requested_by = auth.uid());
-- (no write policies: requests go through request_time_off / review_time_off / cancel_time_off)

-- appointments: everyone with view_all_appointments, plus each professional's OWN bookings
drop policy if exists appointments_team_read on public.appointments;
create policy appointments_team_read on public.appointments for select using (
  public.has_perm(business_id, 'view_all_appointments') or (staff_id is not null and staff_id = public._my_staff_id(business_id)));
drop policy if exists appointment_events_read on public.appointment_events;
create policy appointment_events_read on public.appointment_events for select using (
  exists (select 1 from public.appointments a where a.id = appointment_id and
    (a.customer_user_id = auth.uid() or public.has_perm(a.business_id, 'view_all_appointments') or (a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id)))));
create policy internal_notes_read on public.appointment_internal_notes for select using (
  public.has_perm(business_id, 'view_all_appointments') or exists (select 1 from public.appointments a where a.id = appointment_id and a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id)));
create policy change_requests_read on public.appointment_change_requests for select using (
  requested_by = auth.uid() or public.has_perm(business_id, 'manage_appointments'));

-- a professional only counts as bookable for services they're assigned to when the business opts in (or the service is restricted)
create or replace function public._eligible_staff(p_business uuid, p_service uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.id from public.staff_members m
   where m.business_id = p_business and m.is_active and m.removed_at is null
     and (exists (select 1 from public.service_staff ss where ss.service_id = p_service and ss.staff_id = m.id)
          or (not exists (select 1 from public.service_staff ss where ss.service_id = p_service)
              and not coalesce((select s.require_service_assignment from public.booking_settings s where s.business_id = p_business), false)))
   order by m.sort_order, m.display_name;
$$;

-- ───────────────────────── notification helpers ─────────────────────────
create or replace function public._notify_member(p_user uuid, p_business uuid, p_type text, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, business_id) select p_user, p_type, p_title, p_body, p_business where p_user is not null;
$$;
-- business-scoped: owners/managers + (optionally) one professional
create or replace function public._notify_team(p_business uuid, p_staff uuid, p_type text, p_title text, p_body text, p_appt uuid, p_exclude uuid default null) returns void
language sql security definer set search_path = public as $$
  with u as (
    select m.user_id from public.business_members m where m.business_id = p_business and m.role in ('owner','manager')
    union
    select s.user_id from public.staff_members s where s.id = p_staff and s.user_id is not null and s.business_id = p_business)
  insert into public.notifications (user_id, type, title, body, appointment_id, business_id)
  select user_id, p_type, p_title, p_body, p_appt, p_business from u where user_id is not null and user_id is distinct from p_exclude;
$$;

-- ───────────────────────── invitations ─────────────────────────
create or replace function public._validate_perms(p_perms text[]) returns void language plpgsql immutable as $$
begin
  if exists (select 1 from unnest(coalesce(p_perms, '{}')) x where not (x = any(public._grantable_permissions()))) then
    raise exception 'Invalid or ungrantable permission. Billing and ownership always stay with the owner.';
  end if;
end $$;

create or replace function public._assert_staff_capacity(p_business uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_limit integer; v_enabled boolean; v_used integer;
begin
  select f.limit_value, f.enabled into v_limit, v_enabled from public.subscriptions s join public.plan_features f on f.plan_id = s.plan_id and f.feature_key = 'max_staff'
   where s.business_id = p_business and s.status in ('active','trialing');
  if v_enabled is false then raise exception 'Your plan does not include staff members.'; end if;
  if v_limit is not null then
    select (select count(*) from public.staff_members where business_id = p_business and is_active)
         + (select count(*) from public.business_invitations i join public.staff_members m on m.id = i.staff_member_id where i.business_id = p_business and i.status = 'pending' and not m.is_active) into v_used;
    if v_used >= v_limit then raise exception 'Your plan allows % staff member(s). Upgrade to add more.', v_limit; end if;
  end if;
end $$;

drop function if exists public.invite_staff(uuid, text, public.business_role);
create or replace function public.invite_staff_member(p_business uuid, p_name text, p_email text, p_phone text, p_role public.business_role,
    p_permissions text[] default '{}', p_service_ids uuid[] default '{}', p_is_professional boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_email text := lower(btrim(coalesce(p_email, ''))); v_phone text := nullif(btrim(coalesce(p_phone, '')), ''); v_staff uuid; v_inv uuid; perm text; v_user uuid; v_biz text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_role not in ('manager','staff') then raise exception 'Invitations can only grant the manager or staff role.'; end if;
  if p_role = 'manager' then
    if not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the business owner can invite managers.'; end if;
  elsif not public.has_perm(p_business, 'manage_staff') then raise exception 'You are not allowed to invite staff.'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Enter the employee''s name.'; end if;
  if v_email !~ '^\S+@\S+\.\S+$' then raise exception 'Enter a valid email address.'; end if;
  if v_phone is not null and v_phone !~ '^\+639\d{9}$' then raise exception 'Enter a valid Philippine mobile number (e.g. +639171234567).'; end if;
  perform public._validate_perms(p_permissions);
  foreach perm in array coalesce(p_permissions, '{}') loop
    if not public.has_perm(p_business, perm) then raise exception 'You cannot grant the "%" permission because you do not hold it.', perm; end if;
  end loop;
  if exists (select 1 from auth.users u join public.business_members m on m.user_id = u.id and m.business_id = p_business where lower(u.email) = v_email) then
    raise exception 'That person already works at this business.';
  end if;
  if exists (select 1 from unnest(coalesce(p_service_ids, '{}')) s where not exists (select 1 from public.services where id = s and business_id = p_business)) then
    raise exception 'One of the selected services does not belong to this business.';
  end if;

  if p_is_professional then
    perform public._assert_staff_capacity(p_business);
    insert into public.staff_members (business_id, display_name, is_active) values (p_business, btrim(p_name), false) returning id into v_staff;   -- activated when they accept
    insert into public.service_staff (service_id, staff_id) select s, v_staff from unnest(coalesce(p_service_ids, '{}')) s;
  end if;
  begin
    insert into public.business_invitations (business_id, email, role, invited_by, invitee_name, invitee_phone, permissions, staff_member_id)
    values (p_business, v_email, p_role, uid, btrim(p_name), v_phone, coalesce(p_permissions, '{}'), v_staff) returning id into v_inv;
  exception when unique_violation then raise exception 'There is already a pending invitation for that email.'; end;

  -- an existing account gets an in-app notification straight away
  select id into v_user from auth.users where lower(email) = v_email;
  select name into v_biz from public.businesses where id = p_business;
  if v_user is not null then
    insert into public.notifications (user_id, type, title, body, business_id) values (v_user, 'staff_invitation', 'You''re invited to join ' || v_biz, 'Open HYGIEIA → Account to accept.', p_business);
  end if;
  return v_inv;
end $$;

drop function if exists public.accept_invitation(uuid);   -- return type changed (void → business id)
create or replace function public.accept_invitation(p_id uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare i public.business_invitations; v_biz text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into i from public.business_invitations where id = p_id for update;
  if not found or i.status <> 'pending' or i.expires_at < now() then raise exception 'This invitation is no longer valid.'; end if;
  if i.email <> (auth.jwt() ->> 'email')::citext then raise exception 'This invitation was sent to a different email address.'; end if;
  if not exists (select 1 from public.businesses where id = i.business_id and status = 'active') then raise exception 'This business is not active.'; end if;
  if exists (select 1 from public.business_members where business_id = i.business_id and user_id = auth.uid()) then raise exception 'You already work at this business.'; end if;

  insert into public.business_members (business_id, user_id, role, permissions) values (i.business_id, auth.uid(), i.role, i.permissions);
  if i.staff_member_id is not null then
    update public.staff_members set user_id = auth.uid(), is_active = true, removed_at = null where id = i.staff_member_id and (user_id is null or user_id = auth.uid());
    if not found then raise exception 'This invitation''s staff profile is no longer available.'; end if;
  end if;
  update public.business_invitations set status = 'accepted' where id = p_id;
  select name into v_biz from public.businesses where id = i.business_id;
  perform public._notify_team(i.business_id, null, 'staff_joined', coalesce(i.invitee_name, 'A new team member') || ' joined', 'They accepted the invitation to ' || v_biz || '.', null, auth.uid());
  return i.business_id;
end $$;

create or replace function public.revoke_invitation(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare i public.business_invitations;
begin
  select * into i from public.business_invitations where id = p_id for update;
  if not found or i.status <> 'pending' then raise exception 'Invitation not found.'; end if;
  if not public.has_perm(i.business_id, 'manage_staff') then raise exception 'forbidden'; end if;
  update public.business_invitations set status = 'revoked' where id = p_id;
  delete from public.staff_members where id = i.staff_member_id and user_id is null and not exists (select 1 from public.appointments where staff_id = i.staff_member_id);
end $$;

-- ───────────────────────── changing / removing access (authority-checked) ─────────────────────────
create or replace function public.set_member_access(p_business uuid, p_user uuid, p_role public.business_role, p_permissions text[]) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.business_members; perm text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_user = uid then raise exception 'You cannot change your own role or permissions.'; end if;
  select * into t from public.business_members where business_id = p_business and user_id = p_user for update;
  if not found then raise exception 'That person does not work here.'; end if;
  if t.role = 'owner' or p_role = 'owner' then raise exception 'Ownership can only be changed by HYGIEIA administrators.'; end if;
  if p_role not in ('manager','staff') then raise exception 'invalid role'; end if;
  -- only the owner can create or modify managers; others (with manage_staff) can only manage staff-role members
  if (p_role = 'manager' or t.role = 'manager') and not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the owner can manage managers.'; end if;
  if not public.has_perm(p_business, 'manage_staff') then raise exception 'forbidden'; end if;
  perform public._validate_perms(p_permissions);
  foreach perm in array coalesce(p_permissions, '{}') loop
    if not public.has_perm(p_business, perm) then raise exception 'You cannot grant the "%" permission because you do not hold it.', perm; end if;
  end loop;
  update public.business_members set role = p_role, permissions = coalesce(p_permissions, '{}') where business_id = p_business and user_id = p_user;
  perform public._notify_member(p_user, p_business, 'access_changed', 'Your access was updated', 'Your role or permissions in this business changed.');
end $$;

-- moves one booking to another professional at the same time (used by reassignment and by removal)
create or replace function public._reassign(p_appt uuid, p_new_staff uuid) returns text language plpgsql security definer set search_path = public as $$
declare a public.appointments; reason text; v_old uuid; v_ref text;
begin
  select * into a from public.appointments where id = p_appt for update;
  if not found or a.status not in ('pending_payment','confirmed') then return 'not_active'; end if;
  v_old := a.staff_id;
  perform pg_advisory_xact_lock(hashtextextended(least(a.resource_key::text, p_new_staff::text), 8));
  if a.resource_key::text <> p_new_staff::text then perform pg_advisory_xact_lock(hashtextextended(greatest(a.resource_key::text, p_new_staff::text), 8)); end if;
  perform public._sweep_holds(p_new_staff);
  reason := public._slot_reason(a.business_id, a.service_id, p_new_staff, a.starts_at, a.id);
  if reason is not null and reason <> 'too_soon' then return reason; end if;      -- the booking is already made; notice rules don't apply
  begin
    update public.appointments set staff_id = p_new_staff, resource_key = p_new_staff where id = a.id returning reference into v_ref;
  exception when exclusion_violation then return 'conflict'; end;
  perform public._log_event(a.id, 'reassigned', jsonb_build_object('from', v_old, 'to', p_new_staff));
  perform public._notify_team(a.business_id, p_new_staff, 'booking_assigned', 'Appointment assigned to you', 'Ref ' || v_ref, a.id, auth.uid());
  if v_old is not null then perform public._notify_team(a.business_id, v_old, 'booking_reassigned', 'Appointment reassigned', 'Ref ' || v_ref || ' moved to a colleague.', a.id, auth.uid()); end if;
  perform public._notify_user(a.customer_user_id, 'booking_professional_changed', 'Your professional changed', 'Same time, new professional · ref ' || v_ref, a.id);
  return null;
end $$;

create or replace function public.reassign_appointment(p_id uuid, p_new_staff uuid) returns void language plpgsql security definer set search_path = public as $$
declare a public.appointments; r text;
begin
  select * into a from public.appointments where id = p_id;
  if not found then raise exception 'booking not found'; end if;
  if not public.has_perm(a.business_id, 'manage_appointments') then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.staff_members where id = p_new_staff and business_id = a.business_id) then raise exception 'That professional does not work here.'; end if;
  r := public._reassign(p_id, p_new_staff);
  if r is not null then raise exception 'Could not reassign: %', r; end if;
end $$;

-- Revoke someone's access. History is preserved: the professional profile is deactivated, never deleted.
create or replace function public.remove_member_access(p_business uuid, p_user uuid, p_reassign_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.business_members; sm public.staff_members; a record; r text; moved int := 0;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_user = uid then raise exception 'Use "Leave business" to remove yourself.'; end if;
  select * into t from public.business_members where business_id = p_business and user_id = p_user for update;
  if not found then raise exception 'That person does not work here.'; end if;
  if t.role = 'owner' then raise exception 'The owner cannot be removed.'; end if;
  if t.role = 'manager' and not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the owner can remove managers.'; end if;
  if not public.has_perm(p_business, 'manage_staff') then raise exception 'forbidden'; end if;

  select * into sm from public.staff_members where business_id = p_business and user_id = p_user;
  if found then
    for a in select id, reference from public.appointments where staff_id = sm.id and status in ('confirmed','pending_payment') and starts_at > now() order by starts_at loop
      if p_reassign_to is null then raise exception 'This person has upcoming appointments. Choose a colleague to take them over.'; end if;
      if p_reassign_to = sm.id then raise exception 'Choose a different professional.'; end if;
      r := public._reassign(a.id, p_reassign_to);
      if r is not null then raise exception 'Could not move booking % (%). Nobody was removed.', a.reference, r; end if;
      moved := moved + 1;
    end loop;
    update public.staff_members set is_active = false, removed_at = now() where id = sm.id;          -- kept for history
  end if;
  delete from public.business_members where business_id = p_business and user_id = p_user;
  update public.business_invitations set status = 'revoked' where business_id = p_business and status = 'pending' and email = (select lower(email)::citext from auth.users where id = p_user);
  perform public._notify_member(p_user, p_business, 'access_removed', 'Your access was removed', 'You no longer have access to this business workspace.');
  return jsonb_build_object('ok', true, 'reassigned', moved);
end $$;

create or replace function public.leave_business(p_business uuid) returns void language plpgsql security definer set search_path = public as $$
declare t public.business_members; sm public.staff_members;
begin
  select * into t from public.business_members where business_id = p_business and user_id = auth.uid();
  if not found then raise exception 'You do not work here.'; end if;
  if t.role = 'owner' then raise exception 'The owner cannot leave. Ask HYGIEIA support to transfer ownership.'; end if;
  select * into sm from public.staff_members where business_id = p_business and user_id = auth.uid();
  if found and exists (select 1 from public.appointments where staff_id = sm.id and status in ('confirmed','pending_payment') and starts_at > now()) then
    raise exception 'You have upcoming appointments. Ask a manager to reassign them first.';
  end if;
  if found then update public.staff_members set is_active = false, removed_at = now() where id = sm.id; end if;
  delete from public.business_members where business_id = p_business and user_id = auth.uid();
  perform public._notify_team(p_business, null, 'staff_left', 'A team member left', coalesce(sm.display_name, 'Someone') || ' left the business.', null, auth.uid());
end $$;

-- ───────────────────────── time off ─────────────────────────
create or replace function public.request_time_off(p_business uuid, p_start timestamptz, p_end timestamptz, p_reason text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_staff uuid := public._my_staff_id(p_business); v_id uuid; v_name text;
begin
  if v_staff is null then raise exception 'You are not a bookable professional at this business.'; end if;
  if p_end <= p_start then raise exception 'The end must be after the start.'; end if;
  if p_end < now() then raise exception 'That time has already passed.'; end if;
  insert into public.staff_time_off_requests (business_id, staff_id, requested_by, starts_at, ends_at, reason) values (p_business, v_staff, auth.uid(), p_start, p_end, p_reason) returning id into v_id;
  select display_name into v_name from public.staff_members where id = v_staff;
  insert into public.notifications (user_id, type, title, body, business_id)
    select m.user_id, 'time_off_requested', 'Time-off request', v_name || ' requested time off.', p_business
      from public.business_members m where m.business_id = p_business and m.user_id <> auth.uid() and public.has_perm_for(m.business_id, m.user_id, 'approve_time_off');
  return v_id;
end $$;
-- permission check for ANOTHER user (used to address notifications)
create or replace function public.has_perm_for(b uuid, u uuid, p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
     where m.business_id = b and m.user_id = u and z.status = 'active'
       and (m.role = 'owner' or (p not in ('manage_billing','manage_ownership') and (p = any(m.permissions) or p = any(public._role_permissions(m.role))))));
$$;

create or replace function public.review_time_off(p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.staff_time_off_requests; v_conf int := 0; v_user uuid;
begin
  select * into r from public.staff_time_off_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'This request has already been handled.'; end if;
  if not public.has_perm(r.business_id, 'approve_time_off') then raise exception 'forbidden'; end if;
  if r.requested_by = auth.uid() then raise exception 'You cannot review your own request.'; end if;
  update public.staff_time_off_requests set status = case when p_approve then 'approved' else 'rejected' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_id;
  if p_approve then
    -- the availability engine reads blocked_dates, so approval immediately stops this person's slots being offered
    insert into public.blocked_dates (business_id, staff_id, starts_at, ends_at, reason, time_off_request_id) values (r.business_id, r.staff_id, r.starts_at, r.ends_at, coalesce(r.reason, 'Time off'), r.id);
    select count(*) into v_conf from public.appointments a where a.staff_id = r.staff_id and a.status in ('confirmed','pending_payment') and tstzrange(a.starts_at, a.ends_at) && tstzrange(r.starts_at, r.ends_at);
  end if;
  select user_id into v_user from public.staff_members where id = r.staff_id;
  perform public._notify_member(v_user, r.business_id, case when p_approve then 'time_off_approved' else 'time_off_rejected' end,
    case when p_approve then 'Time off approved' else 'Time off not approved' end, coalesce(p_note, ''));
  return jsonb_build_object('ok', true, 'status', case when p_approve then 'approved' else 'rejected' end, 'conflicting_appointments', v_conf);
end $$;

create or replace function public.cancel_time_off(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.staff_time_off_requests;
begin
  select * into r from public.staff_time_off_requests where id = p_id for update;
  if not found or r.requested_by <> auth.uid() or r.status not in ('pending','approved') then raise exception 'forbidden'; end if;
  update public.staff_time_off_requests set status = 'cancelled' where id = p_id;
  delete from public.blocked_dates where time_off_request_id = p_id;
end $$;

-- ───────────────────────── appointment actions for the team ─────────────────────────
drop function if exists public.set_booking_outcome(uuid, text);
create or replace function public.mark_appointment(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = public as $$
declare a public.appointments; v_assigned boolean; v_ok boolean;
begin
  select * into a from public.appointments where id = p_id for update;
  if not found then raise exception 'booking not found'; end if;
  v_assigned := a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id);
  v_ok := public.has_perm(a.business_id, 'manage_appointments') or (v_assigned and public.has_perm(a.business_id, 'mark_appointments'));
  if not v_ok then raise exception 'forbidden'; end if;
  if a.status <> 'confirmed' then raise exception 'Only confirmed bookings can be updated.'; end if;
  if p_action in ('arrived','in_progress','completed') and now() < a.starts_at - interval '60 minutes' then raise exception 'It is too early to update this appointment.'; end if;
  if p_action = 'no_show' and now() < a.starts_at then raise exception 'This appointment has not started yet.'; end if;
  case p_action
    when 'arrived' then update public.appointments set arrived_at = coalesce(arrived_at, now()) where id = a.id;
    when 'in_progress' then update public.appointments set arrived_at = coalesce(arrived_at, now()), started_at = coalesce(started_at, now()) where id = a.id;
    when 'completed' then update public.appointments set status = 'completed', arrived_at = coalesce(arrived_at, now()), started_at = coalesce(started_at, now()) where id = a.id;
    when 'no_show' then update public.appointments set status = 'no_show' where id = a.id;
    else raise exception 'invalid action';
  end case;
  perform public._log_event(a.id, p_action);
end $$;

create or replace function public.add_internal_note(p_id uuid, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare a public.appointments; v_id uuid;
begin
  select * into a from public.appointments where id = p_id;
  if not found then raise exception 'booking not found'; end if;
  if not (public.has_perm(a.business_id, 'view_all_appointments') or (a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id))) then raise exception 'forbidden'; end if;
  insert into public.appointment_internal_notes (appointment_id, business_id, author_id, body) values (a.id, a.business_id, auth.uid(), p_body) returning id into v_id;
  return v_id;
end $$;

create or replace function public.request_appointment_change(p_id uuid, p_kind text, p_message text) returns uuid language plpgsql security definer set search_path = public as $$
declare a public.appointments; v_id uuid;
begin
  select * into a from public.appointments where id = p_id;
  if not found or a.staff_id is null or a.staff_id <> public._my_staff_id(a.business_id) then raise exception 'forbidden'; end if;
  insert into public.appointment_change_requests (appointment_id, business_id, requested_by, kind, message) values (a.id, a.business_id, auth.uid(), p_kind, p_message) returning id into v_id;
  insert into public.notifications (user_id, type, title, body, appointment_id, business_id)
    select m.user_id, 'change_request', 'Appointment change requested', 'Ref ' || a.reference || ': ' || p_message, a.id, a.business_id
      from public.business_members m where m.business_id = a.business_id and m.user_id <> auth.uid() and public.has_perm_for(m.business_id, m.user_id, 'manage_appointments');
  return v_id;
end $$;
create or replace function public.resolve_change_request(p_id uuid, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare r public.appointment_change_requests;
begin
  select * into r from public.appointment_change_requests where id = p_id for update;
  if not found or not public.has_perm(r.business_id, 'manage_appointments') then raise exception 'forbidden'; end if;
  update public.appointment_change_requests set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(), resolution_note = p_note where id = p_id;
end $$;

create or replace function public.post_announcement(p_business uuid, p_title text, p_body text) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (public.has_perm(p_business, 'manage_business_settings') or public.has_business_role(p_business, array['owner','manager']::public.business_role[])) then raise exception 'forbidden'; end if;
  insert into public.notifications (user_id, type, title, body, business_id)
    select m.user_id, 'announcement', p_title, p_body, p_business from public.business_members m where m.business_id = p_business and m.user_id <> auth.uid();
  get diagnostics n = row_count; return n;
end $$;

-- run from a scheduler (pg_cron / Supabase cron) — service role only
create or replace function public.send_appointment_reminders(p_hours int default 24) returns int language plpgsql security definer set search_path = public as $$
declare a record; n int := 0;
begin
  for a in select id, reference, customer_user_id, staff_id, business_id from public.appointments
            where status = 'confirmed' and reminder_sent_at is null and starts_at > now() and starts_at <= now() + make_interval(hours => p_hours) loop
    perform public._notify_user(a.customer_user_id, 'booking_reminder', 'Appointment reminder', 'Your appointment is coming up · ref ' || a.reference, a.id);
    perform public._notify_team(a.business_id, a.staff_id, 'booking_reminder', 'Upcoming appointment', 'Ref ' || a.reference, a.id, null);
    update public.appointments set reminder_sent_at = now() where id = a.id; n := n + 1;
  end loop;
  return n;
end $$;

-- schedule edits notify the affected professional (debounced: one notice per minute)
create or replace function public._notify_schedule_change() returns trigger language plpgsql security definer set search_path = public as $$
declare v_staff uuid := coalesce(new.staff_id, old.staff_id); m public.staff_members;
begin
  select * into m from public.staff_members where id = v_staff;
  if m.user_id is not null and m.user_id is distinct from auth.uid()
     and not exists (select 1 from public.notifications n where n.user_id = m.user_id and n.type = 'schedule_changed' and n.business_id = m.business_id and n.created_at > now() - interval '1 minute') then
    insert into public.notifications (user_id, type, title, body, business_id) values (m.user_id, 'schedule_changed', 'Your schedule changed', 'Open My Schedule to see your new working hours.', m.business_id);
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists staff_schedules_notify on public.staff_schedules;
create trigger staff_schedules_notify after insert or update or delete on public.staff_schedules for each row execute function public._notify_schedule_change();
drop trigger if exists staff_breaks_notify on public.staff_breaks;
create trigger staff_breaks_notify after insert or update or delete on public.staff_breaks for each row execute function public._notify_schedule_change();

-- ───────────────────────── financial data: owner or explicit permission only ─────────────────────────
create or replace function public.business_financials(p_business uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm(p_business, 'view_financials') then raise exception 'forbidden'; end if;
  return (select jsonb_build_object('bookings', count(*), 'deposits_minor', coalesce(sum(paid_minor), 0), 'booked_value_minor', coalesce(sum(price_minor) filter (where status in ('confirmed','completed')), 0),
            'completed_value_minor', coalesce(sum(price_minor) filter (where status = 'completed'), 0))
          from public.appointments where business_id = p_business and starts_at >= p_from and starts_at < p_to);
end $$;

-- customer contact details respect permissions
create or replace function public.get_appointment_customers(p_business uuid)
returns table (appointment_id uuid, full_name text, phone text)
language sql stable security definer set search_path = public as $$
  select a.id, p.full_name, case when public.has_perm(p_business, 'view_customer_contact') then p.phone end
    from public.appointments a join public.profiles p on p.id = a.customer_user_id
   where a.business_id = p_business
     and (public.has_perm(p_business, 'view_all_appointments') or (a.staff_id is not null and a.staff_id = public._my_staff_id(p_business)));
$$;

-- ───────────────────────── booking functions: team rights now come from permissions ─────────────────────────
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
  by_team := public.has_perm(a.business_id, 'cancel_bookings');          -- staff need the owner to grant this explicitly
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
      refund_due_minor = refund, hold_expires_at = null where id = a.id returning * into a;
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

create or replace function public.reschedule_booking(p_id uuid, p_new_start timestamptz, p_new_staff uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); a public.appointments; s public.booking_settings; v public.services; by_team boolean; new_staff uuid; reason text;
  old_res uuid; new_res uuid; v_end timestamptz; v_bs timestamptz; v_be timestamptz; cand uuid; picked boolean := false; first_reason text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_id for update;
  if not found then raise exception 'booking not found'; end if;
  by_team := public.has_perm(a.business_id, 'manage_appointments');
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
  for cand in
    select x from (select coalesce(p_new_staff, a.staff_id) as x, 0 as o where coalesce(p_new_staff, a.staff_id) is not null
                   union all select e, 1 from public._eligible_staff(a.business_id, a.service_id) e where p_new_staff is null and a.staff_id is not null
                   union all select null::uuid, 0 where coalesce(p_new_staff, a.staff_id) is null) c order by o
  loop
    new_res := coalesce(cand, a.business_id);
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

-- ───────────────────────── grants ─────────────────────────
do $$ declare f text; begin
  foreach f in array array['_grantable_permissions()','_role_permissions(public.business_role)','_notifications_fill_business()','_notify_member(uuid,uuid,text,text,text)',
    '_validate_perms(text[])','_assert_staff_capacity(uuid)','_reassign(uuid,uuid)','_notify_schedule_change()','has_perm_for(uuid,uuid,text)']
  loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;

  foreach f in array array['has_perm(uuid,text)','_my_staff_id(uuid)','my_workspaces()','invite_staff_member(uuid,text,text,text,public.business_role,text[],uuid[],boolean)',
    'accept_invitation(uuid)','revoke_invitation(uuid)','set_member_access(uuid,uuid,public.business_role,text[])','reassign_appointment(uuid,uuid)',
    'remove_member_access(uuid,uuid,uuid)','leave_business(uuid)','request_time_off(uuid,timestamptz,timestamptz,text)','review_time_off(uuid,boolean,text)',
    'cancel_time_off(uuid)','mark_appointment(uuid,text)','add_internal_note(uuid,text)','request_appointment_change(uuid,text,text)',
    'resolve_change_request(uuid,text)','post_announcement(uuid,text,text)','business_financials(uuid,timestamptz,timestamptz)',
    'get_appointment_customers(uuid)','cancel_booking(uuid,text)','reschedule_booking(uuid,timestamptz,uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- policies on tables evaluate these for signed-out visitors too (they simply return false/null)
  grant execute on function public.has_perm(uuid, text) to anon;
  grant execute on function public._my_staff_id(uuid) to anon;
  revoke all on function public.send_appointment_reminders(int) from public, anon, authenticated;
  grant execute on function public.send_appointment_reminders(int) to service_role;
end $$;

-- ───────────────────────── helpers for the app ─────────────────────────
-- invitations addressed to the signed-in person's email
create or replace function public.my_invitations()
returns table (id uuid, business_id uuid, business_name text, role public.business_role, invitee_name text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.business_id, b.name, i.role, i.invitee_name, i.expires_at
    from public.business_invitations i join public.businesses b on b.id = i.business_id
   where i.status = 'pending' and i.expires_at > now() and i.email = (auth.jwt() ->> 'email')::citext;
$$;

-- the team of a business, for owners/managers (staff never see this)
create or replace function public.list_team(p_business uuid)
returns table (user_id uuid, full_name text, email text, role public.business_role, permissions text[], staff_id uuid, staff_name text, is_active boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm(p_business, 'manage_staff') or public.has_business_role(p_business, array['owner','manager']::public.business_role[])) then raise exception 'forbidden'; end if;
  return query
    select m.user_id, p.full_name, u.email::text, m.role, m.permissions, sm.id, sm.display_name, coalesce(sm.is_active, true)
      from public.business_members m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id
      left join public.staff_members sm on sm.business_id = m.business_id and sm.user_id = m.user_id
     where m.business_id = p_business order by m.role, p.full_name;
end $$;

revoke all on function public.my_invitations() from public, anon;
grant execute on function public.my_invitations() to authenticated;
revoke all on function public.list_team(uuid) from public, anon;
grant execute on function public.list_team(uuid) to authenticated;
