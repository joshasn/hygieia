-- Business Inspiration: publish/unpublish, tags and links from styles to the business's own services.
-- Customers (and the future AI matcher) may only see PUBLISHED items of a published business; members see everything.

alter table public.inspiration_styles add column if not exists is_published boolean not null default false;
alter table public.inspiration_styles add column if not exists tags text[] not null default '{}';
alter table public.inspiration_media  add column if not exists is_published boolean not null default false;
alter table public.inspiration_media  add column if not exists tags text[] not null default '{}';

-- Anything that already existed was already public; keep it that way once (new rows start unpublished).
update public.inspiration_styles set is_published = true;
update public.inspiration_media  set is_published = true;

create table if not exists public.inspiration_style_services (
  style_id uuid not null references public.inspiration_styles(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (style_id, service_id)
);
alter table public.inspiration_style_services enable row level security;

drop policy if exists inspiration_styles_read on public.inspiration_styles;
create policy inspiration_styles_read on public.inspiration_styles for select
  using ((is_published and public.is_published_business(business_id)) or public.is_business_member(business_id));
drop policy if exists inspiration_media_read on public.inspiration_media;
create policy inspiration_media_read on public.inspiration_media for select
  using ((is_published and public.is_published_business(business_id)) or public.is_business_member(business_id));

create policy inspiration_style_services_read on public.inspiration_style_services for select using (
  exists (select 1 from public.inspiration_styles s where s.id = style_id
          and ((s.is_published and public.is_published_business(s.business_id)) or public.is_business_member(s.business_id))));
-- A style can only be linked to a service of the SAME business.
create policy inspiration_style_services_write on public.inspiration_style_services for all
  using (exists (select 1 from public.inspiration_styles s where s.id = style_id and public.has_perm(s.business_id, 'manage_portfolio')))
  with check (exists (select 1 from public.inspiration_styles s join public.services v on v.id = service_id and v.business_id = s.business_id
                      where s.id = style_id and public.has_perm(s.business_id, 'manage_portfolio')));
