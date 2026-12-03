-- Inspiration Phase 5: staff submissions and the approval workflow.
-- "Approver" = manage_portfolio (owner always; managers only when the owner grants it per member through the existing access settings).
-- Staff can create/edit/submit/withdraw their OWN posts; they can never publish, archive or edit approved content.

-- ───────── review history (kept even if the post is later deleted) ─────────
create table if not exists public.inspiration_reviews (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.inspiration_media(id) on delete set null,
  business_id uuid not null references public.businesses(id) on delete cascade,
  post_title text,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('submitted','withdrawn','approved','rejected','changes_requested','published','unpublished','archived','restored','draft')),
  note text,
  created_at timestamptz not null default clock_timestamp()   -- real time, so entries inside one transaction still sort in order
);
create index if not exists inspiration_reviews_post_idx on public.inspiration_reviews (post_id, created_at);
create index if not exists inspiration_reviews_biz_idx on public.inspiration_reviews (business_id, created_at desc);
alter table public.inspiration_reviews enable row level security;
create policy inspiration_reviews_read on public.inspiration_reviews for select using (
  public.has_perm(business_id, 'manage_portfolio')
  or exists (select 1 from public.inspiration_media m where m.id = post_id and m.staff_user_id = auth.uid()));
-- no insert/update/delete policies: history is written only by the trigger below

create or replace function public._inspiration_log() returns trigger language plpgsql security definer set search_path = public as $$
declare a text;
begin
  if tg_op = 'UPDATE' and new.status = old.status then return new; end if;
  if tg_op = 'INSERT' and new.status = 'draft' then return new; end if;
  a := nullif(current_setting('hygieia.review_action', true), '');
  if a is null then
    a := case new.status when 'published' then 'published' when 'pending_review' then 'submitted' when 'rejected' then 'rejected' when 'changes_requested' then 'changes_requested'
           when 'archived' then 'archived'
           else case when tg_op = 'UPDATE' then (case old.status when 'published' then 'unpublished' when 'pending_review' then 'withdrawn' when 'archived' then 'restored' else 'draft' end) else 'draft' end end;
  end if;
  insert into public.inspiration_reviews (post_id, business_id, post_title, actor_user_id, action, note)
    values (new.id, new.business_id, coalesce(new.title, new.caption), auth.uid(), a, nullif(current_setting('hygieia.review_note', true), ''));
  return new;
end $$;
drop trigger if exists inspiration_media_log on public.inspiration_media;
create trigger inspiration_media_log after insert or update of status on public.inspiration_media for each row execute function public._inspiration_log();

-- ───────── what staff may do to posts ─────────
create or replace function public._inspiration_staff_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is null or public.has_perm(new.business_id, 'manage_portfolio') then return new; end if;   -- approvers (and server-side jobs) are unrestricted
  if tg_op = 'INSERT' then
    if new.staff_user_id is distinct from auth.uid() then raise exception 'You can only add your own work.'; end if;
    if new.status <> 'draft' then raise exception 'New work starts as a draft. Submit it for approval when it is ready.'; end if;
    return new;
  end if;
  if new.business_id <> old.business_id or new.staff_user_id is distinct from old.staff_user_id then raise exception 'You can only change your own work.'; end if;
  if old.status not in ('draft','changes_requested','pending_review') then raise exception 'Published or closed work can only be changed by the business owner or an approver.'; end if;
  if new.status not in ('draft','changes_requested','pending_review') then raise exception 'Only the business owner or an approver can publish work.'; end if;
  if old.status = 'pending_review' and new.status = 'pending_review' then raise exception 'Withdraw this submission before editing it.'; end if;
  if new.status <> old.status and not ((old.status in ('draft','changes_requested') and new.status = 'pending_review')
        or (old.status in ('pending_review','changes_requested') and new.status = 'draft')) then
    raise exception 'That status change is not allowed.'; end if;
  return new;
end $$;
drop trigger if exists inspiration_media_zguard on public.inspiration_media;   -- "z": runs after the legacy is_published sync, so the FINAL status is checked
create trigger inspiration_media_zguard before insert or update on public.inspiration_media for each row execute function public._inspiration_staff_guard();

drop policy if exists inspiration_media_read on public.inspiration_media;
create policy inspiration_media_read on public.inspiration_media for select using (
  (status = 'published' and public.is_published_business(business_id))
  or public.has_perm(business_id, 'manage_portfolio')
  or (staff_user_id = auth.uid() and public.is_business_member(business_id)));
drop policy if exists inspiration_media_staff_insert on public.inspiration_media;
create policy inspiration_media_staff_insert on public.inspiration_media for insert
  with check (staff_user_id = auth.uid() and public.is_business_member(business_id));
drop policy if exists inspiration_media_staff_update on public.inspiration_media;
create policy inspiration_media_staff_update on public.inspiration_media for update
  using (staff_user_id = auth.uid() and public.is_business_member(business_id))
  with check (staff_user_id = auth.uid() and public.is_business_member(business_id));
drop policy if exists inspiration_media_staff_delete on public.inspiration_media;
create policy inspiration_media_staff_delete on public.inspiration_media for delete
  using (staff_user_id = auth.uid() and status in ('draft','changes_requested') and public.is_business_member(business_id));

-- ───────── workflow ─────────
create or replace function public._notify_approvers(p_business uuid, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, business_id)
  select m.user_id, 'portfolio_submitted', p_title, p_body, p_business from public.business_members m
   where m.business_id = p_business and m.user_id is distinct from auth.uid() and (m.role = 'owner' or 'manage_portfolio' = any(m.permissions));
$$;

create or replace function public.submit_post(p_post uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.inspiration_media;
begin
  select * into r from public.inspiration_media where id = p_post for update;
  if not found then raise exception 'Post not found.'; end if;
  if not ((r.staff_user_id = auth.uid() and public.is_business_member(r.business_id)) or public.has_perm(r.business_id, 'manage_portfolio')) then raise exception 'forbidden'; end if;
  if r.status not in ('draft','changes_requested') then raise exception 'This post can''t be submitted right now.'; end if;
  if btrim(coalesce(r.title, '')) = '' then raise exception 'Add a title before submitting.'; end if;
  if r.platform_category_id is null then raise exception 'Choose a category before submitting.'; end if;
  if r.rights_confirmed_at is null then raise exception 'Confirm you have the rights and any needed consent before submitting.'; end if;
  perform set_config('hygieia.review_action', '', true);
  perform set_config('hygieia.review_note', coalesce(p_note, ''), true);
  update public.inspiration_media set status = 'pending_review' where id = p_post;
  perform set_config('hygieia.review_note', '', true);
  perform public._notify_approvers(r.business_id, 'Portfolio work awaiting approval', coalesce(r.title, 'A new post') || ' was submitted for review.');
end $$;

create or replace function public.review_post(p_post uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.inspiration_media; v_status text; v_action text; v_title text; v_body text;
begin
  select * into r from public.inspiration_media where id = p_post for update;
  if not found then raise exception 'Post not found.'; end if;
  if not public.has_perm(r.business_id, 'manage_portfolio') then raise exception 'forbidden'; end if;
  if r.status <> 'pending_review' then raise exception 'This submission has already been handled.'; end if;
  if p_decision not in ('approve','reject','request_changes') then raise exception 'Invalid decision.'; end if;
  if p_decision in ('reject','request_changes') and btrim(coalesce(p_note, '')) = '' then raise exception 'Add a note so the team member knows why.'; end if;
  select case p_decision when 'approve' then 'published' when 'reject' then 'rejected' else 'changes_requested' end,
         case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'changes_requested' end into v_status, v_action;
  perform set_config('hygieia.review_action', v_action, true);
  perform set_config('hygieia.review_note', coalesce(p_note, ''), true);
  update public.inspiration_media set status = v_status where id = p_post;   -- publishing re-checks title, category and rights in the database
  perform set_config('hygieia.review_action', '', true);
  perform set_config('hygieia.review_note', '', true);
  v_title := case p_decision when 'approve' then 'Your portfolio work was approved' when 'reject' then 'Your portfolio work was not approved' else 'Changes requested on your portfolio work' end;
  v_body := coalesce(r.title, 'Your post') || case when btrim(coalesce(p_note, '')) <> '' then ': ' || btrim(p_note) else ' is now live.' end;
  if r.staff_user_id is not null and r.staff_user_id is distinct from auth.uid() then
    insert into public.notifications (user_id, type, title, body, business_id) values (r.staff_user_id, 'portfolio_' || v_action, v_title, v_body, r.business_id);
  end if;
end $$;

-- A staff member's own engagement numbers (saves on their own work).
create or replace function public.my_post_saves(p_business uuid) returns table (post_id uuid, saves bigint)
language sql stable security definer set search_path = public as $$
  select p.id, count(i.id) from public.inspiration_media p left join public.inspiration_board_items i on i.post_id = p.id
   where p.business_id = p_business and p.staff_user_id = auth.uid() and public.is_business_member(p_business) group by p.id;
$$;
grant execute on function public.submit_post(uuid, text), public.review_post(uuid, text, text), public.my_post_saves(uuid) to authenticated;
revoke execute on function public.submit_post(uuid, text), public.review_post(uuid, text, text), public.my_post_saves(uuid), public._notify_approvers(uuid, text, text) from anon, public;
