-- HYGIEIA — Staff removal workflow
-- Preview → decide per appointment (reassign / cancel / keep for later) → ONE atomic transaction that applies the
-- decisions, revokes access, preserves history and writes an audit record. Nothing is ever cancelled silently and
-- no upcoming appointment can be left unmanaged. Requires migrations 0001–0010.

alter table public.staff_members add column if not exists deactivated_at timestamptz;

create table if not exists public.staff_removal_audit (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  staff_id uuid references public.staff_members(id) on delete set null,
  staff_user_id uuid,
  staff_name text not null,
  performed_by uuid not null references auth.users(id),
  mode text not null check (mode in ('finalize','deactivate_keep','resolve_later','remove_member')),
  reason text,
  summary jsonb not null default '{}',
  details jsonb not null default '[]',       -- one entry per appointment: {appointment_id, reference, action, to_staff, refund_minor}
  created_at timestamptz not null default now()
);
create index if not exists staff_removal_audit_biz_idx on public.staff_removal_audit (business_id, created_at desc);
alter table public.staff_removal_audit enable row level security;
create policy staff_removal_audit_read on public.staff_removal_audit for select using (public.has_perm(business_id, 'manage_staff'));
-- (no write policies: the audit trail can only be written by the workflow functions)

-- ───────────────────────── customer-facing wording ─────────────────────────
create or replace function public._reassign(p_appt uuid, p_new_staff uuid) returns text language plpgsql security definer set search_path = public as $$
declare a public.appointments; reason text; v_old uuid; v_ref text; v_name text;
begin
  select * into a from public.appointments where id = p_appt for update;
  if not found or a.status not in ('pending_payment','confirmed') then return 'not_active'; end if;
  v_old := a.staff_id;
  perform pg_advisory_xact_lock(hashtextextended(least(a.resource_key::text, p_new_staff::text), 8));
  if a.resource_key::text <> p_new_staff::text then perform pg_advisory_xact_lock(hashtextextended(greatest(a.resource_key::text, p_new_staff::text), 8)); end if;
  perform public._sweep_holds(p_new_staff);
  reason := public._slot_reason(a.business_id, a.service_id, p_new_staff, a.starts_at, a.id);
  if reason is not null and reason <> 'too_soon' then return reason; end if;      -- the booking already exists; notice rules don't apply
  begin
    update public.appointments set staff_id = p_new_staff, resource_key = p_new_staff where id = a.id returning reference into v_ref;
  exception when exclusion_violation then return 'conflict'; end;
  select display_name into v_name from public.staff_members where id = p_new_staff;
  perform public._log_event(a.id, 'reassigned', jsonb_build_object('from', v_old, 'to', p_new_staff));
  perform public._notify_team(a.business_id, p_new_staff, 'booking_assigned', 'Appointment assigned to you', 'Ref ' || v_ref, a.id, auth.uid());
  if v_old is not null then perform public._notify_team(a.business_id, v_old, 'booking_reassigned', 'Appointment reassigned', 'Ref ' || v_ref || ' moved to a colleague.', a.id, auth.uid()); end if;
  perform public._notify_user(a.customer_user_id, 'booking_professional_changed', 'Your professional changed',
    'Your appointment is still confirmed. Your assigned professional has changed to ' || coalesce(v_name, 'a colleague') || '. Your appointment date and time remain unchanged. Ref ' || v_ref, a.id);
  return null;
end $$;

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
  by_team := public.has_perm(a.business_id, 'cancel_bookings');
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
    perform public._notify_user(a.customer_user_id, 'booking_cancelled', 'Your appointment was cancelled by the business',
      'Unfortunately, your appointment has been cancelled by the business. Please review your booking details for next steps regarding your deposit or refund. Ref ' || a.reference, a.id);
    perform public._notify_team(a.business_id, a.staff_id, 'booking_cancelled', 'Booking cancelled', 'Ref ' || a.reference, a.id, uid);
  end if;
  return jsonb_build_object('ok', true, 'status', a.status, 'refund_due_minor', refund, 'payment_status', a.payment_status);
end $$;

-- ───────────────────────── preview ─────────────────────────
-- Everything the owner needs to see before deciding. Works for active staff and for already-deactivated ones.
create or replace function public.staff_removal_preview(p_business uuid, p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  sm public.staff_members; a record; cands jsonb; items jsonb := '[]'; in_prog boolean; n_reassign int := 0; n_attention int := 0; n_prog int := 0;
  v_role text; v_services text[]; v_next timestamptz; v_all boolean;
begin
  if not (public.has_perm(p_business, 'manage_staff') or public.has_perm(p_business, 'manage_appointments')) then raise exception 'forbidden'; end if;
  select * into sm from public.staff_members where id = p_staff and business_id = p_business;
  if not found then raise exception 'Professional not found.'; end if;
  select role::text into v_role from public.business_members where business_id = p_business and user_id = sm.user_id;
  select array_agg(s.name order by s.name) into v_services from public.service_staff ss join public.services s on s.id = ss.service_id where ss.staff_id = sm.id;
  v_all := v_services is null;

  for a in
    select ap.id, ap.reference, ap.starts_at, ap.ends_at, ap.status, ap.service_id, ap.payment_status, ap.paid_minor, ap.deposit_minor, ap.started_at,
           sv.name as service_name, pr.full_name as customer_name
      from public.appointments ap left join public.services sv on sv.id = ap.service_id left join public.profiles pr on pr.id = ap.customer_user_id
     where ap.business_id = p_business and ap.staff_id = p_staff and ap.status in ('confirmed','pending_payment') and ap.ends_at > now()
     order by ap.starts_at
  loop
    in_prog := a.started_at is not null or a.starts_at <= now();
    cands := '[]'::jsonb;
    if not in_prog then
      select coalesce(jsonb_agg(jsonb_build_object('staff_id', c.id, 'name', c.display_name) order by c.n_load, c.display_name), '[]'::jsonb) into cands
        from (select m.id, m.display_name,
                     (select count(*) from public.appointments q where q.staff_id = m.id and q.status in ('confirmed','pending_payment') and q.starts_at > now()) as n_load
                from public.staff_members m
               where m.business_id = p_business and m.is_active and m.removed_at is null and m.id <> p_staff
                 and coalesce(public._slot_reason(p_business, a.service_id, m.id, a.starts_at, a.id), 'ok') in ('ok','too_soon')) c;
      if jsonb_array_length(cands) > 0 then n_reassign := n_reassign + 1; else n_attention := n_attention + 1; end if;
    else n_prog := n_prog + 1; end if;
    items := items || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status,
        'service', a.service_name, 'customer', a.customer_name, 'payment_status', a.payment_status, 'paid_minor', a.paid_minor, 'deposit_minor', a.deposit_minor,
        'in_progress', in_prog, 'candidates', cands);
    if not in_prog and v_next is null then v_next := a.starts_at; end if;
  end loop;

  return jsonb_build_object(
    'staff', jsonb_build_object('id', sm.id, 'name', sm.display_name, 'user_id', sm.user_id, 'role', v_role, 'is_active', sm.is_active, 'removed', sm.removed_at is not null),
    'services', coalesce(to_jsonb(v_services), '[]'::jsonb), 'services_all', v_all,
    'upcoming', items,
    'counts', jsonb_build_object('upcoming', jsonb_array_length(items), 'in_progress', n_prog, 'reassignable', n_reassign, 'needs_attention', n_attention),
    'next_appointment', v_next,
    'pending_time_off', (select count(*) from public.staff_time_off_requests where staff_id = p_staff and status = 'pending'),
    'open_change_requests', (select count(*) from public.appointment_change_requests r join public.appointments x on x.id = r.appointment_id where x.staff_id = p_staff and r.status = 'open'),
    'pending_invitations', (select count(*) from public.business_invitations where staff_member_id = p_staff and status = 'pending'),
    'other_active_staff', (select count(*) from public.staff_members where business_id = p_business and is_active and removed_at is null and id <> p_staff));
end $$;

-- ───────────────────────── apply decisions (atomic) ─────────────────────────
-- p_plan = [{appointment_id, action: 'reassign'|'cancel', to_staff?}]. Any failure aborts EVERYTHING (raises), so a
-- replacement that became unavailable can never leave a half-processed list. The message starts with PLAN_FAILED: + JSON.
create or replace function public._apply_plan(p_business uuid, p_staff uuid, p_plan jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare item jsonb; a public.appointments; r text; res jsonb; details jsonb := '[]'; failures jsonb := '[]'; v_to uuid; v_action text; v_name text;
begin
  for item in select * from jsonb_array_elements(coalesce(p_plan, '[]'::jsonb)) loop
    v_action := item->>'action';
    select * into a from public.appointments where id = (item->>'appointment_id')::uuid and business_id = p_business and staff_id = p_staff for update;
    if not found or a.status not in ('confirmed','pending_payment') or a.started_at is not null or a.starts_at <= now() then
      failures := failures || jsonb_build_object('appointment_id', item->>'appointment_id', 'reason', 'not_eligible'); continue;
    end if;
    begin
      if v_action = 'reassign' then
        v_to := (item->>'to_staff')::uuid;
        if v_to is null or v_to = p_staff or not exists (select 1 from public.staff_members where id = v_to and business_id = p_business and is_active and removed_at is null) then
          failures := failures || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'reason', 'invalid_replacement'); continue;
        end if;
        r := public._reassign(a.id, v_to);
        if r is not null then failures := failures || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'reason', r); continue; end if;
        select display_name into v_name from public.staff_members where id = v_to;
        details := details || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'action', 'reassigned', 'to_staff', v_to, 'to_name', v_name);
      elsif v_action = 'cancel' then
        res := public.cancel_booking(a.id, coalesce(nullif(btrim(p_reason), ''), 'The professional is no longer available'));
        details := details || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'action', 'cancelled', 'refund_minor', coalesce((res->>'refund_due_minor')::int, 0));
      else
        failures := failures || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'reason', 'unknown_action');
      end if;
    exception when others then
      failures := failures || jsonb_build_object('appointment_id', a.id, 'reference', a.reference, 'reason', sqlerrm);
    end;
  end loop;
  if jsonb_array_length(failures) > 0 then raise exception 'PLAN_FAILED:%', failures::text; end if;
  return details;
end $$;

-- ───────────────────────── remove / deactivate ─────────────────────────
-- p_mode 'finalize'        : every upcoming appointment must be reassigned or cancelled in p_plan; access is revoked.
-- p_mode 'deactivate_keep' : (owner only) access is revoked and the professional stops being bookable NOW; appointments
--                            not in p_plan stay assigned, visible to admins, listed as needing attention until resolved.
create or replace function public.remove_staff_member(p_business uuid, p_staff uuid, p_mode text, p_plan jsonb default '[]', p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); sm public.staff_members; t public.business_members; details jsonb; n_re int; n_ca int; n_left int; n_prog int; unresolved int; v_biz text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_mode not in ('finalize','deactivate_keep') then raise exception 'invalid mode'; end if;
  if not public.has_perm(p_business, 'manage_staff') then raise exception 'forbidden'; end if;
  select * into sm from public.staff_members where id = p_staff and business_id = p_business for update;
  if not found then raise exception 'Professional not found.'; end if;
  if sm.removed_at is not null then raise exception 'This professional was already removed.'; end if;
  if p_mode = 'deactivate_keep' and not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the owner can keep appointments temporarily.'; end if;

  if sm.user_id is not null then
    if sm.user_id = uid then raise exception 'You cannot remove yourself. Ask the owner.'; end if;
    select * into t from public.business_members where business_id = p_business and user_id = sm.user_id;
    if found then
      if t.role = 'owner' then raise exception 'The owner cannot be removed.'; end if;
      if t.role = 'manager' and not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the owner can remove managers.'; end if;
    end if;
  end if;

  select count(*) into n_prog from public.appointments where staff_id = p_staff and status in ('confirmed','pending_payment') and (started_at is not null or starts_at <= now()) and ends_at > now();
  if p_mode = 'finalize' then
    select count(*) into unresolved from public.appointments a
     where a.staff_id = p_staff and a.business_id = p_business and a.status in ('confirmed','pending_payment') and a.starts_at > now() and a.started_at is null
       and not exists (select 1 from jsonb_array_elements(coalesce(p_plan, '[]'::jsonb)) i where (i->>'appointment_id')::uuid = a.id);
    if unresolved > 0 then raise exception 'UNRESOLVED:% upcoming appointment(s) still need a decision (reassign or cancel).', unresolved; end if;
  end if;

  details := public._apply_plan(p_business, p_staff, p_plan, p_reason);
  select count(*) filter (where d->>'action' = 'reassigned'), count(*) filter (where d->>'action' = 'cancelled') into n_re, n_ca from jsonb_array_elements(details) d;
  select count(*) into n_left from public.appointments where staff_id = p_staff and business_id = p_business and status in ('confirmed','pending_payment') and ends_at > now();

  -- revoke access and take them out of the booking engine (history is untouched)
  if sm.user_id is not null then
    delete from public.business_members where business_id = p_business and user_id = sm.user_id;
    select name into v_biz from public.businesses where id = p_business;
    perform public._notify_member(sm.user_id, p_business, 'access_removed', 'Your access was removed', 'You no longer have access to ' || coalesce(v_biz, 'this business') || '.');
  end if;
  update public.staff_members set is_active = false, deactivated_at = now(), removed_at = case when n_left = 0 then now() end where id = p_staff;
  update public.staff_time_off_requests set status = 'cancelled' where staff_id = p_staff and status = 'pending';
  update public.business_invitations set status = 'revoked' where staff_member_id = p_staff and status = 'pending';
  update public.appointment_change_requests set status = 'resolved', resolved_by = uid, resolved_at = now(), resolution_note = 'Staff member removed'
   where status = 'open' and appointment_id in (select id from public.appointments where staff_id = p_staff);

  insert into public.staff_removal_audit (business_id, staff_id, staff_user_id, staff_name, performed_by, mode, reason, summary, details)
  values (p_business, p_staff, sm.user_id, sm.display_name, uid, p_mode, p_reason,
          jsonb_build_object('reassigned', n_re, 'cancelled', n_ca, 'left_for_later', n_left, 'in_progress', n_prog), details);

  perform public._notify_team(p_business, null, 'staff_removed', sm.display_name || ' was removed from the team',
    case when n_left > 0 then n_left || ' appointment(s) still need to be reassigned or cancelled.' else 'All their upcoming appointments were handled.' end, null, uid);
  return jsonb_build_object('ok', true, 'mode', p_mode, 'reassigned', n_re, 'cancelled', n_ca, 'left_for_later', n_left, 'in_progress', n_prog);
end $$;

-- Later: handle what an earlier "keep temporarily" left behind.
create or replace function public.resolve_staff_appointments(p_business uuid, p_staff uuid, p_plan jsonb, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sm public.staff_members; details jsonb; n_re int; n_ca int; n_left int;
begin
  if not public.has_perm(p_business, 'manage_appointments') then raise exception 'forbidden'; end if;
  select * into sm from public.staff_members where id = p_staff and business_id = p_business for update;
  if not found or sm.is_active then raise exception 'Only appointments of a deactivated professional can be resolved here.'; end if;
  details := public._apply_plan(p_business, p_staff, p_plan, p_reason);
  select count(*) filter (where d->>'action' = 'reassigned'), count(*) filter (where d->>'action' = 'cancelled') into n_re, n_ca from jsonb_array_elements(details) d;
  select count(*) into n_left from public.appointments where staff_id = p_staff and business_id = p_business and status in ('confirmed','pending_payment') and ends_at > now();
  if n_left = 0 and sm.removed_at is null then update public.staff_members set removed_at = now() where id = p_staff; end if;
  insert into public.staff_removal_audit (business_id, staff_id, staff_user_id, staff_name, performed_by, mode, reason, summary, details)
  values (p_business, p_staff, sm.user_id, sm.display_name, auth.uid(), 'resolve_later', p_reason, jsonb_build_object('reassigned', n_re, 'cancelled', n_ca, 'left_for_later', n_left), details);
  return jsonb_build_object('ok', true, 'reassigned', n_re, 'cancelled', n_ca, 'left_for_later', n_left);
end $$;

-- Deactivated professionals that still hold upcoming appointments (these must never be forgotten).
create or replace function public.staff_with_orphaned_appointments(p_business uuid)
returns table (staff_id uuid, staff_name text, appointments bigint, next_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm(p_business, 'manage_appointments') or public.has_perm(p_business, 'view_all_appointments')) then raise exception 'forbidden'; end if;
  return query
    select m.id, m.display_name, count(a.id), min(a.starts_at)
      from public.staff_members m join public.appointments a on a.staff_id = m.id and a.status in ('confirmed','pending_payment') and a.ends_at > now()
     where m.business_id = p_business and not m.is_active
     group by m.id, m.display_name;
end $$;

-- Members who are not bookable professionals (e.g. a manager with no calendar): nothing to reassign.
create or replace function public.remove_team_member(p_business uuid, p_user uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.business_members; v_name text; sm public.staff_members;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_user = uid then raise exception 'You cannot remove yourself. Ask the owner.'; end if;
  if not public.has_perm(p_business, 'manage_staff') then raise exception 'forbidden'; end if;
  select * into t from public.business_members where business_id = p_business and user_id = p_user for update;
  if not found then raise exception 'That person does not work here.'; end if;
  if t.role = 'owner' then raise exception 'The owner cannot be removed.'; end if;
  if t.role = 'manager' and not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the owner can remove managers.'; end if;
  select * into sm from public.staff_members where business_id = p_business and user_id = p_user and removed_at is null;
  if found then raise exception 'This person is a bookable professional. Use the staff removal flow so their appointments are handled.'; end if;
  select coalesce(full_name, 'Team member') into v_name from public.profiles where id = p_user;
  delete from public.business_members where business_id = p_business and user_id = p_user;
  insert into public.staff_removal_audit (business_id, staff_user_id, staff_name, performed_by, mode, reason) values (p_business, p_user, v_name, uid, 'remove_member', p_reason);
  perform public._notify_member(p_user, p_business, 'access_removed', 'Your access was removed', 'You no longer have access to this business workspace.');
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── older entry points now go through the same audited workflow ─────────────────────────
create or replace function public.remove_member_access(p_business uuid, p_user uuid, p_reassign_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sm public.staff_members; plan jsonb;
begin
  if not public.has_perm(p_business, 'manage_staff') then raise exception 'forbidden'; end if;
  select * into sm from public.staff_members where business_id = p_business and user_id = p_user and removed_at is null limit 1;
  if not found then return public.remove_team_member(p_business, p_user); end if;
  if p_reassign_to is not null and p_reassign_to = sm.id then raise exception 'Choose a different professional.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('appointment_id', id, 'action', 'reassign', 'to_staff', p_reassign_to)), '[]'::jsonb) into plan
    from public.appointments where staff_id = sm.id and status in ('confirmed','pending_payment') and starts_at > now() and started_at is null;
  if jsonb_array_length(plan) > 0 and p_reassign_to is null then raise exception 'This person has upcoming appointments. Choose a colleague to take them over.'; end if;
  return public.remove_staff_member(p_business, sm.id, 'finalize', plan, null);
end $$;

create or replace function public.remove_professional(p_staff uuid, p_reassign_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sm public.staff_members; plan jsonb;
begin
  select * into sm from public.staff_members where id = p_staff;
  if not found then raise exception 'Professional not found.'; end if;
  if not public.has_perm(sm.business_id, 'manage_staff') then raise exception 'forbidden'; end if;
  if p_reassign_to is not null and p_reassign_to = sm.id then raise exception 'Choose a different professional.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('appointment_id', id, 'action', 'reassign', 'to_staff', p_reassign_to)), '[]'::jsonb) into plan
    from public.appointments where staff_id = sm.id and status in ('confirmed','pending_payment') and starts_at > now() and started_at is null;
  if jsonb_array_length(plan) > 0 and p_reassign_to is null then raise exception 'This person has upcoming appointments. Choose a colleague to take them over.'; end if;
  return public.remove_staff_member(sm.business_id, sm.id, 'finalize', plan, null);
end $$;

-- Staff cannot remove themselves (that would bypass the owner's authorization). They can ask.
drop function if exists public.leave_business(uuid);
create or replace function public.request_to_leave(p_business uuid, p_message text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not exists (select 1 from public.business_members where business_id = p_business and user_id = auth.uid() and role <> 'owner') then raise exception 'You do not work here.'; end if;
  select coalesce(full_name, 'A team member') into v_name from public.profiles where id = auth.uid();
  insert into public.notifications (user_id, type, title, body, business_id)
    select m.user_id, 'leave_request', v_name || ' asked to leave the team', coalesce(nullif(btrim(p_message), ''), 'Open Staff management to handle their appointments and remove their access.'), p_business
      from public.business_members m where m.business_id = p_business and m.user_id <> auth.uid() and public.has_perm_for(m.business_id, m.user_id, 'manage_staff');
end $$;

-- ───────────────────────── grants ─────────────────────────
revoke all on function public._apply_plan(uuid, uuid, jsonb, text) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['staff_removal_preview(uuid,uuid)','remove_staff_member(uuid,uuid,text,jsonb,text)','resolve_staff_appointments(uuid,uuid,jsonb,text)',
    'staff_with_orphaned_appointments(uuid)','remove_team_member(uuid,uuid,text)','remove_member_access(uuid,uuid,uuid)','remove_professional(uuid,uuid)',
    'request_to_leave(uuid,text)','cancel_booking(uuid,text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
