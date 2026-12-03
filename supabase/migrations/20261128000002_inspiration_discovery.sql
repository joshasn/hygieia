-- Inspiration Phase 1: platform taxonomy, post status/metadata, public browse/search RPC.
-- Extends the existing inspiration_* tables (no parallel schema). A "post" is an inspiration_media row.

-- ───────── categories: platform rows (business_id IS NULL, admin-managed) + business rows (mapped to a platform row) ─────────
alter table public.inspiration_categories alter column business_id drop not null;
alter table public.inspiration_categories
  add column if not exists parent_id uuid references public.inspiration_categories(id) on delete restrict,
  add column if not exists slug text,
  add column if not exists description text,
  add column if not exists cover_image_url text,
  add column if not exists is_active boolean not null default true,
  add column if not exists platform_category_id uuid references public.inspiration_categories(id) on delete set null;
create unique index if not exists inspiration_categories_platform_slug on public.inspiration_categories (slug) where business_id is null;
create index if not exists inspiration_categories_parent_idx on public.inspiration_categories (parent_id);

-- A business category may only point at a platform category, and a platform category is never owned by a business.
create or replace function public._inspiration_category_guard() returns trigger language plpgsql as $$
begin
  if new.platform_category_id is not null then
    if new.business_id is null then raise exception 'platform categories cannot map to another category'; end if;
    if not exists (select 1 from public.inspiration_categories p where p.id = new.platform_category_id and p.business_id is null) then
      raise exception 'platform_category_id must reference a platform category'; end if;
  end if;
  if new.parent_id is not null and not exists (select 1 from public.inspiration_categories p
        where p.id = new.parent_id and p.business_id is not distinct from new.business_id) then
    raise exception 'parent category must belong to the same owner (platform or the same business)'; end if;
  return new;
end $$;
drop trigger if exists inspiration_category_guard on public.inspiration_categories;
create trigger inspiration_category_guard before insert or update on public.inspiration_categories
  for each row execute function public._inspiration_category_guard();

drop policy if exists inspiration_categories_read on public.inspiration_categories;
create policy inspiration_categories_read on public.inspiration_categories for select using (
  (business_id is null and is_active)
  or (business_id is not null and is_active and public.is_published_business(business_id))
  or public.is_business_member(business_id) or public.is_admin());
-- Business write policy (has_perm(business_id, ...)) evaluates to NULL for platform rows, so owners can never edit them.
drop policy if exists inspiration_categories_admin_write on public.inspiration_categories;
create policy inspiration_categories_admin_write on public.inspiration_categories for all
  using (business_id is null and public.is_admin()) with check (business_id is null and public.is_admin());

-- ───────── posts ─────────
alter table public.inspiration_media
  add column if not exists media_type text not null default 'image',
  add column if not exists title text,
  add column if not exists description text,
  add column if not exists staff_user_id uuid references auth.users(id) on delete set null,
  add column if not exists linked_service_id uuid references public.services(id) on delete set null,
  add column if not exists platform_category_id uuid references public.inspiration_categories(id) on delete set null,
  add column if not exists status text not null default 'draft',
  add column if not exists published_at timestamptz,
  add column if not exists rights_confirmed_at timestamptz,
  add column if not exists rights_confirmed_by uuid references auth.users(id) on delete set null;
alter table public.inspiration_media drop constraint if exists inspiration_media_type_chk;
alter table public.inspiration_media add constraint inspiration_media_type_chk check (media_type in ('image','video'));
alter table public.inspiration_media drop constraint if exists inspiration_media_status_chk;
alter table public.inspiration_media add constraint inspiration_media_status_chk
  check (status in ('draft','pending_review','changes_requested','published','rejected','archived'));

-- Backfill from the legacy flag (rights confirmation is NOT backfilled: it will be requested on the next edit; enforced in the business phase).
update public.inspiration_media set status = case when is_published then 'published' else 'draft' end,
       published_at = case when is_published then coalesce(published_at, created_at) end
 where status = 'draft' and (is_published or published_at is null);

-- Keep legacy `is_published` and `status` in step so existing web/mobile business screens keep working.
create or replace function public._inspiration_media_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.is_published is distinct from old.is_published and new.status = old.status then
    new.status := case when new.is_published then 'published' else (case when old.status = 'published' then 'draft' else old.status end) end;
  end if;
  new.is_published := (new.status = 'published');
  if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  if new.status <> 'published' and tg_op = 'UPDATE' and old.status = 'published' then new.published_at := null; end if;
  if new.linked_service_id is not null and not exists
     (select 1 from public.services s where s.id = new.linked_service_id and s.business_id = new.business_id) then
    raise exception 'linked service must belong to the same business'; end if;
  if new.platform_category_id is not null and not exists
     (select 1 from public.inspiration_categories c where c.id = new.platform_category_id and c.business_id is null) then
    raise exception 'platform_category_id must reference a platform category'; end if;
  return new;
end $$;
drop trigger if exists inspiration_media_sync on public.inspiration_media;
create trigger inspiration_media_sync before insert or update on public.inspiration_media
  for each row execute function public._inspiration_media_sync();

create index if not exists inspiration_media_public_idx on public.inspiration_media (published_at desc, id desc) where status = 'published';
create index if not exists inspiration_media_cat_idx on public.inspiration_media (platform_category_id) where status = 'published';
create index if not exists inspiration_media_tags_idx on public.inspiration_media using gin (tags);
create index if not exists inspiration_media_biz_idx on public.inspiration_media (business_id, status);

drop policy if exists inspiration_media_read on public.inspiration_media;
create policy inspiration_media_read on public.inspiration_media for select
  using ((status = 'published' and public.is_published_business(business_id)) or public.is_business_member(business_id));

-- ───────── seed the platform taxonomy (idempotent; editable by admins afterwards) ─────────
do $$
declare
  tree jsonb := '{
   "Nails":["French Tips","Chrome Nails","Gel Nails","Acrylic Nails","Minimalist Nails","Floral Nails","Bridal Nails","3D Nail Art","Cat Eye Nails","Short Nail Designs","Long Nail Designs"],
   "Lashes":["Classic Lashes","Hybrid Lashes","Volume Lashes","Mega Volume","Wispy Lashes","Wet Look","Natural Lashes","Cat Eye Lashes","Doll Eye Lashes"],
   "Hair":["Haircuts","Hair Coloring","Balayage","Highlights","Hair Treatments","Hairstyles","Hair Extensions"],
   "Brows":["Brow Shaping","Brow Lamination","Brow Tinting","Microblading"],
   "Beauty and Skin":["Facials","Skincare Treatments","Makeup","Waxing","Other Beauty Services"],
   "Tattoos":["Fine Line","Minimalist","Floral","Script","Traditional","Custom Designs"]}';
  order_ text[] := array['Nails','Lashes','Hair','Brows','Beauty and Skin','Tattoos'];
  top text; child text; pid uuid; i int := 0; j int;
  function_slug text;
begin
  foreach top in array order_ loop
    i := i + 1;
    insert into public.inspiration_categories (business_id, name, slug, sort_order)
      values (null, top, lower(regexp_replace(top, '[^a-zA-Z0-9]+', '-', 'g')), i)
      on conflict (slug) where business_id is null do nothing;
    select id into pid from public.inspiration_categories where business_id is null and slug = lower(regexp_replace(top, '[^a-zA-Z0-9]+', '-', 'g'));
    j := 0;
    for child in select jsonb_array_elements_text(tree -> top) loop
      j := j + 1;
      insert into public.inspiration_categories (business_id, name, slug, parent_id, sort_order)
        values (null, child, lower(regexp_replace(top, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || lower(regexp_replace(child, '[^a-zA-Z0-9]+', '-', 'g')), pid, j)
        on conflict (slug) where business_id is null do nothing;
    end loop;
  end loop;
end $$;

-- ───────── public browse / search / detail ─────────
-- Runs with the caller's rights, so RLS decides what is visible: anon and customers get PUBLISHED posts of PUBLISHED businesses only.
-- Business members also see their own drafts through RLS, so the status filter below is applied explicitly for discovery.
create or replace function public.browse_inspiration(
  p_q text default null, p_category text default null, p_business uuid default null,
  p_id uuid default null, p_exclude uuid default null, p_limit integer default 30, p_offset integer default 0)
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text)
language sql stable security invoker set search_path = public as $$
  select m.id, m.image_url, m.media_type, coalesce(m.title, m.caption, s.name), m.caption, m.description, m.tags, m.published_at,
         b.id, b.slug, b.name, b.city_municipality, b.is_verified,
         pc.slug, pc.name, ppc.name, s.name,
         v.id, v.name, v.price_minor, v.duration_minutes,
         sm.display_name, 'business_portfolio'::text
    from public.inspiration_media m
    join public.businesses b on b.id = m.business_id and b.is_published and b.status = 'active'
    left join public.inspiration_categories pc on pc.id = m.platform_category_id
    left join public.inspiration_categories ppc on ppc.id = pc.parent_id
    left join public.inspiration_styles s on s.id = m.style_id
    left join public.services v on v.id = m.linked_service_id and v.is_active
    left join public.staff_members sm on sm.user_id = m.staff_user_id and sm.business_id = m.business_id
   where m.status = 'published'
     and (p_id is null or m.id = p_id)
     and (p_exclude is null or m.id <> p_exclude)
     and (p_business is null or m.business_id = p_business)
     and (p_category is null or pc.slug = p_category or ppc.slug = p_category)
     and (p_q is null or btrim(p_q) = '' or not exists (
           select 1 from unnest(string_to_array(lower(btrim(p_q)), ' ')) as w(t)
            where t <> '' and not (
              lower(concat_ws(' ', m.title, m.caption, m.description, s.name, pc.name, ppc.name, b.name, v.name, sm.display_name, array_to_string(m.tags, ' ')))
                like '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\')))
   order by m.published_at desc nulls last, m.id desc
   limit least(greatest(coalesce(p_limit, 30), 1), 60) offset greatest(coalesce(p_offset, 0), 0);
$$;
grant execute on function public.browse_inspiration(text,text,uuid,uuid,uuid,integer,integer) to anon, authenticated;
