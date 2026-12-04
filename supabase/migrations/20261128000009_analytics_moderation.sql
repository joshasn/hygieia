-- Inspiration Phase 9: engagement analytics, content reports, admin moderation. See docs/ANALYTICS_MODERATION_PLAN.md.

-- ───────── analytics events (RPC-only) ─────────
create table if not exists public.inspiration_events (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.inspiration_media(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('view','share','service_click','profile_click','search_appearance')),
  created_at timestamptz not null default now()
);
create index if not exists inspiration_events_post_idx on public.inspiration_events (post_id, event_type, created_at);
create index if not exists inspiration_events_biz_idx on public.inspiration_events (business_id, created_at);
create index if not exists inspiration_events_dedupe_idx on public.inspiration_events (user_id, post_id, event_type, created_at desc);
alter table public.inspiration_events enable row level security;
revoke all on public.inspiration_events from anon, authenticated;

create or replace function public.record_inspiration_events(p_posts uuid[], p_type text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); n integer;
begin
  if v_uid is null then return 0; end if;                                   -- signed-out traffic is not recorded
  if p_type is null or p_type not in ('view','share','service_click','profile_click','search_appearance') then raise exception 'Unknown event type.'; end if;
  if p_posts is null or cardinality(p_posts) = 0 then return 0; end if;
  if cardinality(p_posts) > 50 then raise exception 'Too many posts in one call.'; end if;
  if (select count(*) from public.inspiration_events where user_id = v_uid and created_at > now() - interval '1 hour') >= 600 then
    raise exception 'Too many events. Please try again later.'; end if;
  insert into public.inspiration_events (post_id, business_id, user_id, event_type)
  select p.id, p.business_id, v_uid, p_type
    from public.inspiration_media p
   where p.id = any(p_posts) and p.status = 'published' and public.is_published_business(p.business_id)
     and not public.is_business_member(p.business_id)
     and not exists (select 1 from public.inspiration_events e where e.user_id = v_uid and e.post_id = p.id and e.event_type = p_type and e.created_at > now() - interval '30 minutes');
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.post_analytics(p_business uuid, p_days integer default 30)
returns table (post_id uuid, title text, status text, image_url text, views bigint, unique_viewers bigint, saves bigint, shares bigint,
               service_clicks bigint, profile_clicks bigint, search_appearances bigint, bookings_started bigint, bookings_confirmed bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_days integer := least(greatest(coalesce(p_days, 30), 1), 365); v_since timestamptz; v_all boolean;
begin
  v_since := now() - make_interval(days => v_days);
  v_all := public.has_perm(p_business, 'view_operational_analytics');
  if not v_all and not public.is_business_member(p_business) then raise exception 'forbidden'; end if;
  return query
  select p.id, p.title, p.status, p.image_url,
    (select count(*) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'view' and e.created_at >= v_since),
    (select count(distinct e.user_id) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'view' and e.created_at >= v_since),
    (select count(*) from public.inspiration_board_items i where i.post_id = p.id and i.created_at >= v_since),
    (select count(*) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'share' and e.created_at >= v_since),
    (select count(*) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'service_click' and e.created_at >= v_since),
    (select count(*) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'profile_click' and e.created_at >= v_since),
    (select count(*) from public.inspiration_events e where e.post_id = p.id and e.event_type = 'search_appearance' and e.created_at >= v_since),
    (select count(distinct r.appointment_id) from public.booking_references r where r.post_id = p.id and r.created_at >= v_since),
    (select count(distinct r.appointment_id) from public.booking_references r join public.appointments a on a.id = r.appointment_id
      where r.post_id = p.id and r.created_at >= v_since and a.status in ('confirmed','completed'))
  from public.inspiration_media p
  where p.business_id = p_business and (v_all or p.staff_user_id = auth.uid())
  order by p.created_at desc;
end $$;

-- ───────── reports + moderation ─────────
alter table public.inspiration_media add column if not exists moderation_hold boolean not null default false;

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.inspiration_media(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('not_the_business_work','misleading','inappropriate','no_consent','copyright','other')),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists content_reports_one_open on public.content_reports (post_id, reporter_id) where status = 'open';
create index if not exists content_reports_queue_idx on public.content_reports (status, created_at);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from anon, authenticated;
grant select on public.content_reports to authenticated;
drop policy if exists content_reports_own_read on public.content_reports;
create policy content_reports_own_read on public.content_reports for select using (reporter_id = auth.uid() or public.is_admin());

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.inspiration_media(id) on delete set null,
  business_id uuid references public.businesses(id) on delete set null,
  admin_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('take_down','dismiss','restore')),
  note text,
  created_at timestamptz not null default now()
);
alter table public.moderation_actions enable row level security;
revoke all on public.moderation_actions from anon, authenticated;
grant select on public.moderation_actions to authenticated;
drop policy if exists moderation_actions_admin_read on public.moderation_actions;
create policy moderation_actions_admin_read on public.moderation_actions for select using (public.is_admin());

-- staff guard: admins acting through moderate_post are allowed past it
create or replace function public._inspiration_staff_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is null or public.has_perm(new.business_id, 'manage_portfolio')
     or (public.is_admin() and coalesce(current_setting('hygieia.moderation', true), '') = 'on') then return new; end if;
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

-- the hold can only be changed by an admin through moderate_post; a held post can never be published
create or replace function public._inspiration_moderation_guard() returns trigger language plpgsql as $$
declare v_mod boolean := public.is_admin() and coalesce(current_setting('hygieia.moderation', true), '') = 'on';
begin
  if tg_op = 'INSERT' then if not v_mod then new.moderation_hold := false; end if;
  elsif not v_mod then new.moderation_hold := old.moderation_hold; end if;
  if new.moderation_hold and new.status = 'published' then raise exception 'This post was removed by HYGIEIA moderation and can''t be published.'; end if;
  return new;
end $$;
drop trigger if exists inspiration_media_zzmod on public.inspiration_media;
create trigger inspiration_media_zzmod before insert or update on public.inspiration_media for each row execute function public._inspiration_moderation_guard();

create or replace function public.report_post(p_post uuid, p_reason text, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p public.inspiration_media;
begin
  if v_uid is null then raise exception 'Sign in to report a post.'; end if;
  if p_reason is null or p_reason not in ('not_the_business_work','misleading','inappropriate','no_consent','copyright','other') then raise exception 'Choose a reason.'; end if;
  select * into p from public.inspiration_media where id = p_post;
  if not found or p.status <> 'published' or not public.is_published_business(p.business_id) then raise exception 'Post not found.'; end if;
  if public.is_business_member(p.business_id) then raise exception 'You can''t report your own business''s post.'; end if;
  if (select count(*) from public.content_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 10 then raise exception 'Too many reports today. Please try again tomorrow.'; end if;
  insert into public.content_reports (post_id, business_id, reporter_id, reason, details)
  values (p_post, p.business_id, v_uid, p_reason, nullif(btrim(left(coalesce(p_details, ''), 500)), ''))
  on conflict do nothing;
end $$;

create or replace function public.admin_report_queue(p_status text default 'open')
returns table (post_id uuid, title text, image_url text, business_id uuid, business_name text, post_status text, moderation_hold boolean,
               report_count bigint, reasons text[], details text[], first_reported_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('open','actioned','dismissed') then raise exception 'Unknown status.'; end if;
  return query
  select p.id, p.title, p.image_url, p.business_id, b.name, p.status, p.moderation_hold, count(r.id),
         array_agg(distinct r.reason), array_remove(array_agg(r.details order by r.created_at), null), min(r.created_at)
    from public.content_reports r join public.inspiration_media p on p.id = r.post_id join public.businesses b on b.id = p.business_id
   where r.status = p_status
   group by p.id, b.name
   order by count(r.id) desc, min(r.created_at);
end $$;

create or replace function public.moderate_post(p_post uuid, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare p public.inspiration_media; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_action not in ('take_down','dismiss','restore') then raise exception 'Unknown action.'; end if;
  select * into p from public.inspiration_media where id = p_post for update;
  if not found then raise exception 'Post not found.'; end if;
  if p_action = 'take_down' and v_note is null then raise exception 'Add a note explaining the takedown.'; end if;
  perform set_config('hygieia.moderation', 'on', true);
  if p_action = 'take_down' then
    update public.inspiration_media set moderation_hold = true, status = 'rejected' where id = p_post;
    update public.content_reports set status = 'actioned', handled_by = auth.uid(), handled_at = now() where post_id = p_post and status = 'open';
  elsif p_action = 'dismiss' then
    update public.content_reports set status = 'dismissed', handled_by = auth.uid(), handled_at = now() where post_id = p_post and status = 'open';
  else
    if not p.moderation_hold then raise exception 'This post is not under a moderation hold.'; end if;
    update public.inspiration_media set moderation_hold = false, status = 'draft' where id = p_post;
  end if;
  perform set_config('hygieia.moderation', '', true);
  insert into public.moderation_actions (post_id, business_id, admin_id, action, note) values (p_post, p.business_id, auth.uid(), p_action, v_note);
  if p_action <> 'dismiss' then
    insert into public.notifications (user_id, type, title, body, business_id)
    select u, 'portfolio_moderation',
           case p_action when 'take_down' then 'A portfolio post was removed by HYGIEIA' else 'A removed portfolio post was restored to drafts' end,
           coalesce(p.title, 'A post') || coalesce(': ' || v_note, ''), p.business_id
      from (select m.user_id u from public.business_members m where m.business_id = p.business_id and m.role = 'owner'
            union select p.staff_user_id where p.staff_user_id is not null) z;
  end if;
end $$;

revoke execute on function public.record_inspiration_events(uuid[], text), public.post_analytics(uuid, integer), public.report_post(uuid, text, text),
  public.admin_report_queue(text), public.moderate_post(uuid, text, text) from public, anon;
grant execute on function public.record_inspiration_events(uuid[], text), public.post_analytics(uuid, integer), public.report_post(uuid, text, text),
  public.admin_report_queue(text), public.moderate_post(uuid, text, text) to authenticated;
