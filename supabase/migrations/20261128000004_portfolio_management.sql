-- Inspiration Phase 4: business portfolio management. Publishing now requires a title, a platform category and a rights/consent confirmation.
-- (Rows that were already published before this migration are not affected until they are unpublished and re-published.)

create or replace function public._inspiration_media_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.is_published is distinct from old.is_published and new.status = old.status then
    new.status := case when new.is_published then 'published' else (case when old.status = 'published' then 'draft' else old.status end) end;
  end if;
  new.is_published := (new.status = 'published');

  -- rights confirmation is stamped by the database, never trusted from the client
  if new.rights_confirmed_at is not null and (tg_op = 'INSERT' or old.rights_confirmed_at is null) then
    new.rights_confirmed_at := now(); new.rights_confirmed_by := auth.uid();
  end if;
  if tg_op = 'UPDATE' then
    -- once confirmed, the stamp (who/when) is permanent
    if old.rights_confirmed_at is not null then new.rights_confirmed_at := old.rights_confirmed_at; new.rights_confirmed_by := old.rights_confirmed_by; end if;
  end if;

  -- going live (draft/approved -> published) needs real metadata + rights confirmation
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    if btrim(coalesce(new.title, '')) = '' then raise exception 'Add a title before publishing.'; end if;
    if new.platform_category_id is null then raise exception 'Choose a category before publishing.'; end if;
    if new.rights_confirmed_at is null then raise exception 'Confirm you have the rights and any needed consent to publish this photo.'; end if;
  end if;

  if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  if new.status <> 'published' and tg_op = 'UPDATE' and old.status = 'published' then new.published_at := null; end if;

  if new.linked_service_id is not null and not exists
     (select 1 from public.services s where s.id = new.linked_service_id and s.business_id = new.business_id) then
    raise exception 'linked service must belong to the same business'; end if;
  if new.platform_category_id is not null and not exists
     (select 1 from public.inspiration_categories c where c.id = new.platform_category_id and c.business_id is null) then
    raise exception 'platform_category_id must reference a platform category'; end if;
  if new.staff_user_id is not null and not exists
     (select 1 from public.business_members m where m.business_id = new.business_id and m.user_id = new.staff_user_id) then
    raise exception 'the artist must be a member of this business'; end if;
  return new;
end $$;

-- ───────── real portfolio numbers (aggregates only; no customer identities) ─────────
create or replace function public.portfolio_stats(p_business uuid)
returns table (published bigint, drafts bigint, pending bigint, archived bigint, saves bigint, saving_customers bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm(p_business, 'manage_portfolio') or public.has_perm(p_business, 'view_operational_analytics')) then raise exception 'forbidden'; end if;
  return query
    select count(*) filter (where m.status = 'published'), count(*) filter (where m.status in ('draft','changes_requested')),
           count(*) filter (where m.status = 'pending_review'), count(*) filter (where m.status = 'archived'),
           (select count(*) from public.inspiration_board_items i join public.inspiration_media p on p.id = i.post_id where p.business_id = p_business),
           (select count(distinct b.user_id) from public.inspiration_board_items i join public.inspiration_media p on p.id = i.post_id
              join public.inspiration_boards b on b.id = i.board_id where p.business_id = p_business)
      from public.inspiration_media m where m.business_id = p_business;
end $$;
create or replace function public.portfolio_top_saved(p_business uuid, p_limit integer default 5)
returns table (post_id uuid, title text, image_url text, saves bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm(p_business, 'manage_portfolio') or public.has_perm(p_business, 'view_operational_analytics')) then raise exception 'forbidden'; end if;
  return query
    select p.id, coalesce(p.title, p.caption), p.image_url, count(i.id)
      from public.inspiration_media p join public.inspiration_board_items i on i.post_id = p.id
     where p.business_id = p_business group by p.id order by count(i.id) desc, p.created_at desc limit least(greatest(p_limit, 1), 20);
end $$;
grant execute on function public.portfolio_stats(uuid), public.portfolio_top_saved(uuid, integer) to authenticated;
revoke execute on function public.portfolio_stats(uuid), public.portfolio_top_saved(uuid, integer) from anon, public;
