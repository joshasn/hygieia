-- Remove a bookable professional (with or without an app account) without losing history.
-- Upcoming bookings must be handed to a colleague first; past appointments keep their original professional.
create or replace function public.remove_professional(p_staff uuid, p_reassign_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sm public.staff_members; a record; r text; moved int := 0;
begin
  select * into sm from public.staff_members where id = p_staff for update;
  if not found then raise exception 'Professional not found.'; end if;
  if not public.has_perm(sm.business_id, 'manage_staff') then raise exception 'forbidden'; end if;
  if sm.removed_at is not null then raise exception 'This professional was already removed.'; end if;

  -- someone with an account: use the full access-removal path (revokes their workspace access too)
  if sm.user_id is not null and exists (select 1 from public.business_members where business_id = sm.business_id and user_id = sm.user_id) then
    return public.remove_member_access(sm.business_id, sm.user_id, p_reassign_to);
  end if;

  for a in select id, reference from public.appointments where staff_id = sm.id and status in ('confirmed','pending_payment') and starts_at > now() order by starts_at loop
    if p_reassign_to is null then raise exception 'This person has upcoming appointments. Choose a colleague to take them over.'; end if;
    if p_reassign_to = sm.id then raise exception 'Choose a different professional.'; end if;
    r := public._reassign(a.id, p_reassign_to);
    if r is not null then raise exception 'Could not move booking % (%). Nobody was removed.', a.reference, r; end if;
    moved := moved + 1;
  end loop;
  update public.staff_members set is_active = false, removed_at = now() where id = sm.id;           -- kept for history
  update public.business_invitations set status = 'revoked' where staff_member_id = sm.id and status = 'pending';
  return jsonb_build_object('ok', true, 'reassigned', moved);
end $$;
revoke all on function public.remove_professional(uuid, uuid) from public, anon;
grant execute on function public.remove_professional(uuid, uuid) to authenticated;
