-- HYGIEIA full setup: all migrations in order (generated from supabase/migrations/).
-- Run once in the Supabase SQL Editor on a fresh project.


-- ============================================================
-- 20261127000001_core_schema.sql
-- ============================================================

-- HYGIEIA Phase 1 — core schema
-- Greenfield project: no prior schema existed. Everything is idempotent where practical.
-- Business-owned tables carry business_id and are protected by RLS (see 0002).

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ───────────────────────── enums ─────────────────────────
do $$ begin
  create type public.business_role as enum ('owner', 'manager', 'staff');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.appointment_status as enum ('requested', 'confirmed', 'completed', 'cancelled', 'no_show');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'incomplete');
exception when duplicate_object then null; end $$;

-- ───────────────────────── helpers ─────────────────────────
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ───────────────────────── profiles (1:1 auth.users) ─────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  phone text,                                  -- E.164, e.g. +639171234567
  locale text not null default 'en',           -- 'en' now, 'fil' later
  region text, province text, city_municipality text, barangay text,
  active_business_id uuid,                     -- last-used workspace (UI hint only, never trusted for auth)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_phone_ph check (phone is null or phone ~ '^\+639\d{9}$')
);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── plans & entitlements ─────────────────────────
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                   -- 'free' | 'starter' | 'professional' | 'premium'
  name text not null,
  description text,
  price_minor integer not null default 0 check (price_minor >= 0),  -- centavos
  currency text not null default 'PHP',
  billing_interval text not null default 'month',
  is_public boolean not null default true,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger plans_updated before update on public.plans
  for each row execute function public.set_updated_at();

-- Feature entitlements + usage limits live in data, not in frontend code.
create table if not exists public.plan_features (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id) on delete cascade,
  feature_key text not null,                   -- e.g. 'ai_receptionist', 'max_staff'
  enabled boolean not null default true,
  limit_value integer,                         -- null = unlimited when enabled
  created_at timestamptz not null default now(),
  unique (plan_id, feature_key)
);

-- ───────────────────────── businesses ─────────────────────────
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug citext not null unique,
  name text not null,
  tagline text,
  description text,
  cover_image_url text,
  logo_url text,
  phone text,
  email text,
  -- Philippine address structure
  region text, province text, city_municipality text, barangay text,
  street_address text,
  latitude double precision, longitude double precision,
  price_tier smallint check (price_tier between 1 and 3),  -- 1 ₱ / 2 ₱₱ / 3 ₱₱₱ — descriptive only, never used for ranking
  timezone text not null default 'Asia/Manila',
  is_published boolean not null default false,
  is_verified boolean not null default false,  -- set by HYGIEIA staff only
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger businesses_updated before update on public.businesses
  for each row execute function public.set_updated_at();
create index if not exists businesses_city_idx on public.businesses (city_municipality) where is_published;

create table if not exists public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.business_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index if not exists business_members_user_idx on public.business_members (user_id);

create table if not exists public.business_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  sort_order integer not null default 0
);

create table if not exists public.business_category_links (
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid not null references public.business_categories(id) on delete cascade,
  primary key (business_id, category_id)
);

-- ───────────────────────── services, portfolio ─────────────────────────
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.business_categories(id),
  name text not null,
  description text,
  price_minor integer not null check (price_minor >= 0),   -- centavos, PHP
  duration_minutes integer not null check (duration_minutes > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger services_updated before update on public.services
  for each row execute function public.set_updated_at();
create index if not exists services_business_idx on public.services (business_id);

create table if not exists public.portfolios (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  image_url text not null,
  caption text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists portfolios_business_idx on public.portfolios (business_id);

-- ───────────────────────── customers (business CRM) & appointments ─────────────────────────
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,  -- linked when the customer has an account
  full_name text not null,
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_phone_ph check (phone is null or phone ~ '^\+639\d{9}$')
);
create trigger customers_updated before update on public.customers
  for each row execute function public.set_updated_at();
create index if not exists customers_business_idx on public.customers (business_id);

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  customer_user_id uuid references auth.users(id) on delete set null,
  service_id uuid references public.services(id) on delete set null,
  staff_user_id uuid references auth.users(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.appointment_status not null default 'requested',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create trigger appointments_updated before update on public.appointments
  for each row execute function public.set_updated_at();
create index if not exists appointments_business_time_idx on public.appointments (business_id, starts_at);
create index if not exists appointments_customer_user_idx on public.appointments (customer_user_id);

-- ───────────────────────── favorites, reviews ─────────────────────────
create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, business_id)
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  body text,
  created_at timestamptz not null default now(),
  unique (business_id, user_id, appointment_id)
);
create index if not exists reviews_business_idx on public.reviews (business_id);

-- ───────────────────────── inspiration ─────────────────────────
create table if not exists public.inspiration_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.inspiration_styles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.inspiration_categories(id) on delete set null,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.inspiration_media (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  style_id uuid references public.inspiration_styles(id) on delete cascade,
  category_id uuid references public.inspiration_categories(id) on delete set null,
  image_url text not null,
  caption text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- ───────────────────────── subscriptions ─────────────────────────
-- Provider-agnostic. Payment provider ids are filled by webhooks (Phase 2); no credentials stored here.
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  status public.subscription_status not null default 'active',
  provider text,                                -- 'paymongo' | 'xendit' | ... (future)
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ───────────────────────── membership helper functions ─────────────────────────
create or replace function public.is_business_member(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m where m.business_id = b and m.user_id = auth.uid());
$$;

create or replace function public.has_business_role(b uuid, roles public.business_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m
                 where m.business_id = b and m.user_id = auth.uid() and m.role = any(roles));
$$;

-- Atomic workspace creation: business + owner membership + free subscription.
create or replace function public.create_business_workspace(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_plan uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'invalid slug'; end if;

  insert into public.businesses (name, slug, created_by) values (p_name, p_slug, auth.uid())
  returning id into v_id;
  insert into public.business_members (business_id, user_id, role) values (v_id, auth.uid(), 'owner');
  select id into v_plan from public.plans where code = 'free';
  if v_plan is not null then
    insert into public.subscriptions (business_id, plan_id, status) values (v_id, v_plan, 'active');
  end if;
  update public.profiles set active_business_id = v_id where id = auth.uid();
  return v_id;
end $$;

revoke all on function public.create_business_workspace(text, text) from public;
grant execute on function public.create_business_workspace(text, text) to authenticated;


-- ============================================================
-- 20261127000002_rls_policies.sql
-- ============================================================

-- HYGIEIA Phase 1 — Row Level Security
-- Principle: deny by default; public can read only published business data;
-- writes require business membership (and role) verified in the database.

alter table public.profiles               enable row level security;
alter table public.plans                  enable row level security;
alter table public.plan_features          enable row level security;
alter table public.businesses             enable row level security;
alter table public.business_members       enable row level security;
alter table public.business_categories    enable row level security;
alter table public.business_category_links enable row level security;
alter table public.services               enable row level security;
alter table public.portfolios             enable row level security;
alter table public.customers              enable row level security;
alter table public.appointments           enable row level security;
alter table public.favorites              enable row level security;
alter table public.reviews                enable row level security;
alter table public.inspiration_categories enable row level security;
alter table public.inspiration_styles     enable row level security;
alter table public.inspiration_media      enable row level security;
alter table public.subscriptions          enable row level security;

-- helper: is this business publicly visible?
create or replace function public.is_published_business(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = b and is_published);
$$;

-- profiles: own row only
create policy profiles_select_own on public.profiles for select using (id = auth.uid());
create policy profiles_update_own on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- plans / features: public catalogue (read-only; managed via service role)
create policy plans_read on public.plans for select using (is_active and is_public);
create policy plan_features_read on public.plan_features for select using (
  exists (select 1 from public.plans p where p.id = plan_id and p.is_active and p.is_public));

-- categories: public read
create policy categories_read on public.business_categories for select using (true);

-- businesses
create policy businesses_read on public.businesses for select
  using (is_published or public.is_business_member(id));
create policy businesses_update on public.businesses for update
  using (public.has_business_role(id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(id, array['owner','manager']::public.business_role[]));
create policy businesses_delete on public.businesses for delete
  using (public.has_business_role(id, array['owner']::public.business_role[]));
-- INSERT intentionally has no policy: use create_business_workspace().
-- Note: is_verified must only be changed by service role; enforced by trigger below.

create or replace function public.protect_business_privileged_columns()
returns trigger language plpgsql as $$
begin
  if auth.role() <> 'service_role' and new.is_verified is distinct from old.is_verified then
    raise exception 'is_verified can only be changed by HYGIEIA staff';
  end if;
  return new;
end $$;
create trigger businesses_protect before update on public.businesses
  for each row execute function public.protect_business_privileged_columns();

-- business_members: members see their team; owner manages; nobody self-promotes
create policy members_read on public.business_members for select
  using (user_id = auth.uid() or public.is_business_member(business_id));
create policy members_insert on public.business_members for insert
  with check (public.has_business_role(business_id, array['owner']::public.business_role[]));
create policy members_update on public.business_members for update
  using (public.has_business_role(business_id, array['owner']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner']::public.business_role[]));
create policy members_delete on public.business_members for delete
  using (public.has_business_role(business_id, array['owner']::public.business_role[]) or user_id = auth.uid());

create policy category_links_read on public.business_category_links for select
  using (public.is_published_business(business_id) or public.is_business_member(business_id));
create policy category_links_write on public.business_category_links for all
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));

-- generic pattern for public-readable, member-writable catalogue tables
do $$
declare t text;
begin
  foreach t in array array['services','portfolios','inspiration_categories','inspiration_styles','inspiration_media']
  loop
    execute format('create policy %I on public.%I for select using (public.is_published_business(business_id) or public.is_business_member(business_id))', t||'_read', t);
    execute format('create policy %I on public.%I for all using (public.has_business_role(business_id, array[''owner'',''manager'']::public.business_role[])) with check (public.has_business_role(business_id, array[''owner'',''manager'']::public.business_role[]))', t||'_write', t);
  end loop;
end $$;

-- customers (private CRM): members only
create policy customers_member on public.customers for all
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

-- appointments: business members manage; customers see/create their own
create policy appointments_member on public.appointments for all
  using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));
create policy appointments_customer_read on public.appointments for select
  using (customer_user_id = auth.uid());
create policy appointments_customer_request on public.appointments for insert
  with check (customer_user_id = auth.uid() and status = 'requested'
              and public.is_published_business(business_id));
create policy appointments_customer_cancel on public.appointments for update
  using (customer_user_id = auth.uid())
  with check (customer_user_id = auth.uid() and status = 'cancelled');

-- favorites: own only
create policy favorites_own on public.favorites for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- reviews: public read on published; authors write their own
create policy reviews_read on public.reviews for select
  using (public.is_published_business(business_id) or user_id = auth.uid());
create policy reviews_insert on public.reviews for insert
  with check (user_id = auth.uid() and public.is_published_business(business_id)
              and not public.is_business_member(business_id));
create policy reviews_update on public.reviews for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy reviews_delete on public.reviews for delete using (user_id = auth.uid());

-- subscriptions: owners/managers read; writes via service role (payment webhooks) only
create policy subscriptions_read on public.subscriptions for select
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));


-- ============================================================
-- 20261127000003_seed_reference_data.sql
-- ============================================================

-- Reference data only (categories, proposed plans). No sample businesses are seeded.
-- PROPOSED PHP prices for testing — not final. Change rows, not code.

insert into public.business_categories (slug, name, sort_order) values
  ('nails','Nails',1), ('lashes','Lashes',2), ('hair','Hair',3),
  ('barbers','Barbers',4), ('esthetics','Esthetics',5), ('other','Other beauty services',6)
on conflict (slug) do nothing;

insert into public.plans (code, name, description, price_minor, sort_order) values
  ('free','Free','Get listed and take requests.',0,1),
  ('starter','Starter','Calendar and customers for solo professionals.',49900,2),
  ('professional','Professional','Team tools and AI assistants.',99900,3),
  ('premium','Premium','Full suite for multi-staff salons.',179900,4)
on conflict (code) do nothing;

-- limit_value null + enabled = unlimited
insert into public.plan_features (plan_id, feature_key, enabled, limit_value)
select p.id, f.key, f.enabled, f.lim
from public.plans p
join (values
  ('free','max_staff',true,1), ('free','max_services',true,10), ('free','max_portfolio_items',true,12),
  ('free','calendar',true,null), ('free','customer_management',false,null),
  ('free','ai_receptionist',false,null), ('free','ai_marketing',false,null), ('free','analytics',false,null),
  ('starter','max_staff',true,2), ('starter','max_services',true,30), ('starter','max_portfolio_items',true,60),
  ('starter','calendar',true,null), ('starter','customer_management',true,null),
  ('starter','ai_receptionist',false,null), ('starter','ai_marketing',false,null), ('starter','analytics',false,null),
  ('professional','max_staff',true,8), ('professional','max_services',true,100), ('professional','max_portfolio_items',true,300),
  ('professional','calendar',true,null), ('professional','customer_management',true,null),
  ('professional','ai_receptionist',true,null), ('professional','ai_marketing',true,null), ('professional','analytics',true,null),
  ('premium','max_staff',true,null), ('premium','max_services',true,null), ('premium','max_portfolio_items',true,null),
  ('premium','calendar',true,null), ('premium','customer_management',true,null),
  ('premium','ai_receptionist',true,null), ('premium','ai_marketing',true,null), ('premium','analytics',true,null)
) as f(code,key,enabled,lim) on f.code = p.code
on conflict (plan_id, feature_key) do nothing;


-- ============================================================
-- 20261127000004_phase2_booking_and_media.sql
-- ============================================================

-- HYGIEIA Phase 2 — opening hours, booking integrity, discovery view, media storage.
-- Requires migrations 0001–0003.

-- ───────────────── opening hours (Asia/Manila local times) ─────────────────
create table if not exists public.business_hours (
  business_id uuid not null references public.businesses(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  opens time,
  closes time,
  is_closed boolean not null default false,
  primary key (business_id, weekday),
  check (is_closed or (opens is not null and closes is not null and closes > opens))
);
alter table public.business_hours enable row level security;
create policy business_hours_read on public.business_hours for select
  using (public.is_published_business(business_id) or public.is_business_member(business_id));
create policy business_hours_write on public.business_hours for all
  using (public.has_business_role(business_id, array['owner','manager']::public.business_role[]))
  with check (public.has_business_role(business_id, array['owner','manager']::public.business_role[]));

-- ───────────────── booking integrity ─────────────────
-- Server decides ends_at and rejects invalid / overlapping requests; clients can't forge these.
create or replace function public.validate_appointment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_service public.services;
begin
  -- Terminal statuses (cancelled/completed/no_show) must stay editable even if the service was later removed.
  if new.status not in ('requested','confirmed') then return new; end if;
  if new.service_id is null then raise exception 'service required'; end if;
  select * into v_service from public.services
   where id = new.service_id and business_id = new.business_id and is_active;
  if not found then raise exception 'invalid service for this business'; end if;

  if tg_op = 'INSERT' and new.starts_at <= now() then
    raise exception 'appointment must be in the future';
  end if;

  new.ends_at := new.starts_at + make_interval(mins => v_service.duration_minutes);

  if new.status in ('requested','confirmed') and exists (
    select 1 from public.appointments a
     where a.business_id = new.business_id
       and a.id is distinct from new.id
       and a.status = 'confirmed'
       and tstzrange(a.starts_at, a.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'that time is no longer available';
  end if;
  return new;
end $$;

drop trigger if exists appointments_validate on public.appointments;
create trigger appointments_validate before insert or update of starts_at, service_id, status on public.appointments
  for each row execute function public.validate_appointment();

-- Busy windows only (no customer data) so the app can offer free slots.
create or replace function public.get_busy_slots(p_business uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.starts_at, a.ends_at from public.appointments a
   where a.business_id = p_business and a.status = 'confirmed'
     and a.starts_at < p_to and a.ends_at > p_from
     and public.is_published_business(p_business);
$$;
revoke all on function public.get_busy_slots(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_busy_slots(uuid, timestamptz, timestamptz) to anon, authenticated;

-- ───────────────── discovery listing (RLS applies: security_invoker) ─────────────────
create or replace view public.business_listings with (security_invoker = true) as
select
  b.id, b.slug, b.name, b.tagline, b.description, b.cover_image_url, b.logo_url,
  b.city_municipality, b.barangay, b.price_tier, b.is_verified,
  coalesce((select min(s.price_minor) from public.services s where s.business_id = b.id and s.is_active), 0) as min_price_minor,
  coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id), 0) as avg_rating,
  (select count(*) from public.reviews r where r.business_id = b.id) as review_count,
  coalesce((select array_agg(c.slug) from public.business_category_links l
            join public.business_categories c on c.id = l.category_id where l.business_id = b.id), '{}') as category_slugs
from public.businesses b
where b.is_published;
grant select on public.business_listings to anon, authenticated;

-- ───────────────── media storage ─────────────────
insert into storage.buckets (id, name, public)
values ('business-media', 'business-media', true)
on conflict (id) do nothing;

-- Objects live under <business_id>/…; only members of that business may write.
create policy business_media_read on storage.objects for select using (bucket_id = 'business-media');
create policy business_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));
create policy business_media_update on storage.objects for update to authenticated
  using (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));
create policy business_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'business-media' and public.is_business_member(((storage.foldername(name))[1])::uuid));

-- ───────────────── customer contact for a business's own appointments ─────────────────
-- Profiles are private (own-row RLS). Members may see name/phone ONLY for people who booked with their business.
create or replace function public.get_appointment_customers(p_business uuid)
returns table (appointment_id uuid, full_name text, phone text)
language sql stable security definer set search_path = public as $$
  select a.id, p.full_name, p.phone
    from public.appointments a
    join public.profiles p on p.id = a.customer_user_id
   where a.business_id = p_business and public.is_business_member(p_business);
$$;
revoke all on function public.get_appointment_customers(uuid) from public;
grant execute on function public.get_appointment_customers(uuid) to authenticated;


-- ============================================================
-- 20261127000005_business_applications.sql
-- ============================================================

-- HYGIEIA — Business application & approval system
-- Rule: anyone can join as a customer; only approved applicants can operate a business.
-- Enforcement is in the database (RLS + SECURITY DEFINER workflow functions), never in the UI.
-- Requires migrations 0001–0004.

-- ───────────────────────── enums ─────────────────────────
do $$ begin create type public.application_status as enum
  ('draft','submitted','under_review','info_required','approved','rejected','suspended');
exception when duplicate_object then null; end $$;
do $$ begin create type public.business_type as enum
  ('solo_professional','home_based','salon','studio','multi_location');
exception when duplicate_object then null; end $$;
do $$ begin create type public.applicant_role as enum
  ('owner','co_owner','authorized_representative');
exception when duplicate_object then null; end $$;
do $$ begin create type public.review_action as enum
  ('submitted','review_started','info_requested','info_provided','approved','rejected','suspended','reinstated');
exception when duplicate_object then null; end $$;

-- ───────────────────────── admins ─────────────────────────
-- Rows are created ONLY by the database owner (SQL editor / service role). No client policy can insert.
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'reviewer' check (role in ('reviewer','admin')),
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
create policy admin_users_self_read on public.admin_users for select using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid() and role = 'admin');
$$;

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id),
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
create policy audit_admin_read on public.admin_audit_log for select using (public.is_admin());

-- ───────────────────────── businesses: suspension state ─────────────────────────
alter table public.businesses
  add column if not exists status text not null default 'active' check (status in ('active','suspended')),
  add column if not exists suspension_reason text,
  add column if not exists suspended_at timestamptz;

-- A suspended business loses ALL operating rights: members, publishing, public visibility, bookings.
create or replace function public.is_business_member(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
                  where m.business_id = b and m.user_id = auth.uid() and z.status = 'active');
$$;
create or replace function public.has_business_role(b uuid, roles public.business_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
                  where m.business_id = b and m.user_id = auth.uid() and m.role = any(roles) and z.status = 'active');
$$;
create or replace function public.is_published_business(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = b and is_published and status = 'active');
$$;
-- Read-only: lets a suspended business's owner still SEE the business row (and why it's suspended).
create or replace function public.is_member_any_status(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m where m.business_id = b and m.user_id = auth.uid());
$$;

drop policy if exists businesses_read on public.businesses;
create policy businesses_read on public.businesses for select
  using ((is_published and status = 'active') or public.is_member_any_status(id) or public.is_admin());

-- Membership changes: no direct inserts (invitations / approval only); owners can't mint other owners.
drop policy if exists members_insert on public.business_members;
drop policy if exists members_update on public.business_members;
drop policy if exists members_delete on public.business_members;
drop policy if exists members_read on public.business_members;
create policy members_read on public.business_members for select
  using (user_id = auth.uid() or public.is_business_member(business_id) or public.is_admin());
create policy members_update on public.business_members for update
  using (role <> 'owner' and public.has_business_role(business_id, array['owner']::public.business_role[]))
  with check (role in ('manager','staff') and public.has_business_role(business_id, array['owner']::public.business_role[]));
create policy members_delete on public.business_members for delete
  using (role <> 'owner' and (public.has_business_role(business_id, array['owner']::public.business_role[]) or user_id = auth.uid()));

-- Workspace creation is no longer self-service. Only admin_approve_application() creates businesses.
create or replace function public.create_business_workspace(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Business workspaces are created when a business application is approved.';
end $$;
revoke all on function public.create_business_workspace(text, text) from public, anon, authenticated;

-- ───────────────────────── verification policy (configurable data) ─────────────────────────
-- PROPOSED policy for review by the business/legal team — change rows, not code.
create table if not exists public.business_verification_requirements (
  id uuid primary key default gen_random_uuid(),
  business_type public.business_type not null,
  doc_type text not null,
  label text not null,
  description text,
  is_required boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  unique (business_type, doc_type)
);
alter table public.business_verification_requirements enable row level security;
create policy bvr_read on public.business_verification_requirements for select to authenticated using (is_active or public.is_admin());
create policy bvr_admin_write on public.business_verification_requirements for all
  using (public.is_super_admin()) with check (public.is_super_admin());

insert into public.business_verification_requirements (business_type, doc_type, label, description, is_required, sort_order) values
 ('solo_professional','government_id','Valid government-issued ID','Passport, driver''s license, UMID, PhilID or similar.',true,1),
 ('solo_professional','dti_registration','DTI business name registration','If you operate under a registered business name.',false,2),
 ('solo_professional','mayors_permit',E'Mayor''s / business permit','If your city requires one for your activity.',false,3),
 ('solo_professional','additional','Other supporting document','Certificates, portfolio links or anything else that helps us verify you.',false,9),

 ('home_based','government_id','Valid government-issued ID','Passport, driver''s license, UMID, PhilID or similar.',true,1),
 ('home_based','barangay_clearance','Barangay clearance or local permit','Proof you may operate from your home address.',true,2),
 ('home_based','dti_registration','DTI business name registration','If registered.',false,3),
 ('home_based','mayors_permit',E'Mayor''s / business permit','If applicable.',false,4),
 ('home_based','additional','Other supporting document',null,false,9),

 ('salon','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('salon','dti_or_sec','DTI or SEC registration','DTI (sole proprietorship) or SEC (partnership/corporation).',true,2),
 ('salon','mayors_permit',E'Mayor''s / business permit','Current permit for the salon location.',true,3),
 ('salon','bir_registration','BIR Certificate of Registration (Form 2303)','Recommended.',false,4),
 ('salon','additional','Other supporting document',null,false,9),

 ('studio','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('studio','dti_or_sec','DTI or SEC registration',null,true,2),
 ('studio','mayors_permit',E'Mayor''s / business permit',null,true,3),
 ('studio','bir_registration','BIR Certificate of Registration (Form 2303)','Recommended.',false,4),
 ('studio','additional','Other supporting document',null,false,9),

 ('multi_location','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('multi_location','dti_or_sec','DTI or SEC registration',null,true,2),
 ('multi_location','mayors_permit',E'Mayor''s / business permit (main branch)',null,true,3),
 ('multi_location','bir_registration','BIR Certificate of Registration (Form 2303)',null,false,4),
 ('multi_location','additional','Other supporting document (e.g. list of branches)',null,false,9)
on conflict (business_type, doc_type) do nothing;

-- Applies to every business type when the applicant is not the owner.
-- (Checked in submit_application: authorized_representative must upload 'proof_of_authority'.)

-- ───────────────────────── applications ─────────────────────────
create table if not exists public.business_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  previous_application_id uuid references public.business_applications(id) on delete set null,
  status public.application_status not null default 'draft',

  -- Step 1 — applicant
  legal_name text,
  applicant_email text,
  applicant_phone text,
  applicant_city text,
  applicant_province text,
  applicant_role public.applicant_role,

  -- Step 2 — business
  business_name text,
  category_slugs text[] not null default '{}',
  description text,
  street_address text,
  barangay text,
  city_municipality text,
  province text,
  region text,
  business_phone text,
  business_email text,
  social_links jsonb not null default '{}',
  website text,

  -- Step 3 — details
  business_type public.business_type,
  team_size integer check (team_size is null or team_size between 1 and 10000),
  services_offered text[] not null default '{}',
  monthly_appointments_estimate integer check (monthly_appointments_estimate is null or monthly_appointments_estimate >= 0),
  operating_hours jsonb,                       -- [{weekday,opens,closes,is_closed}] ×7, Asia/Manila

  -- Step 5 — consent
  terms_accepted_at timestamptz,
  privacy_accepted_at timestamptz,
  terms_version text,

  -- workflow (writable only by the workflow functions)
  submitted_at timestamptz,
  review_started_at timestamptz,
  reviewed_at timestamptz,
  reviewer_id uuid references auth.users(id),
  decision_reason text,
  requested_info text,
  approved_at timestamptz,
  suspended_at timestamptz,
  business_id uuid references public.businesses(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),

  constraint applicant_phone_ph check (applicant_phone is null or applicant_phone ~ '^\+639\d{9}$'),
  constraint business_phone_fmt check (business_phone is null or business_phone ~ '^\+?[0-9 ()\-]{7,20}$')
);
-- One open application per person. Rejected/approved ones don't block a new application.
create unique index if not exists business_applications_one_open
  on public.business_applications (applicant_id) where status in ('draft','submitted','under_review','info_required');
create index if not exists business_applications_status_idx on public.business_applications (status, submitted_at);
create index if not exists business_applications_business_idx on public.business_applications (business_id);

alter table public.business_applications enable row level security;
create policy applications_read on public.business_applications for select using (applicant_id = auth.uid() or public.is_admin());
create policy applications_edit on public.business_applications for update
  using (applicant_id = auth.uid() and status in ('draft','info_required'))
  with check (applicant_id = auth.uid() and status in ('draft','info_required'));
create policy applications_delete_draft on public.business_applications for delete
  using (applicant_id = auth.uid() and status = 'draft');
-- No INSERT policy: applications are created through start_application().

create or replace function public.protect_application_columns()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.last_activity_at := now();
  if coalesce(current_setting('hygieia.workflow', true), '') <> 'on' then
    if new.status is distinct from old.status or new.applicant_id is distinct from old.applicant_id
       or new.submitted_at is distinct from old.submitted_at or new.review_started_at is distinct from old.review_started_at
       or new.reviewed_at is distinct from old.reviewed_at or new.reviewer_id is distinct from old.reviewer_id
       or new.decision_reason is distinct from old.decision_reason or new.requested_info is distinct from old.requested_info
       or new.approved_at is distinct from old.approved_at or new.suspended_at is distinct from old.suspended_at
       or new.business_id is distinct from old.business_id or new.previous_application_id is distinct from old.previous_application_id then
      raise exception 'These fields can only be changed through the review workflow.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_protect on public.business_applications;
create trigger applications_protect before update on public.business_applications
  for each row execute function public.protect_application_columns();

-- ───────────────────────── documents ─────────────────────────
create table if not exists public.business_application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.business_applications(id) on delete cascade,
  doc_type text not null,
  file_name text not null,
  storage_path text not null unique,           -- <application_id>/<uuid>-<file>
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp','image/heic')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (storage_path like application_id::text || '/%')
);
create index if not exists bad_app_idx on public.business_application_documents (application_id);
alter table public.business_application_documents enable row level security;
create policy bad_read on public.business_application_documents for select using (
  public.is_admin() or exists (select 1 from public.business_applications a where a.id = application_id and a.applicant_id = auth.uid()));
create policy bad_insert on public.business_application_documents for insert to authenticated with check (
  uploaded_by = auth.uid() and exists (select 1 from public.business_applications a
    where a.id = application_id and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));
create policy bad_delete on public.business_application_documents for delete using (
  exists (select 1 from public.business_applications a
    where a.id = application_id and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));

-- ───────────────────────── review history (append-only) ─────────────────────────
create table if not exists public.business_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.business_applications(id) on delete cascade,
  actor_id uuid references auth.users(id),
  action public.review_action not null,
  from_status public.application_status,
  to_status public.application_status,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists bar_app_idx on public.business_application_reviews (application_id, created_at);
alter table public.business_application_reviews enable row level security;
create policy bar_read on public.business_application_reviews for select using (
  public.is_admin() or exists (select 1 from public.business_applications a where a.id = application_id and a.applicant_id = auth.uid()));
-- No insert/update/delete policies: history is written only by the workflow functions.

-- ───────────────────────── notifications ─────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  application_id uuid references public.business_applications(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy notifications_own_read on public.notifications for select using (user_id = auth.uid());
create policy notifications_own_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.notifications from authenticated, anon;
grant update (read_at) on public.notifications to authenticated;     -- users may only mark as read

-- Push tokens: stored now; delivery (Expo push service) is wired in a later step.
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios','android')),
  created_at timestamptz not null default now()
);
alter table public.push_tokens enable row level security;
create policy push_tokens_own on public.push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- internal helpers (not callable by clients)
create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_app uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, application_id) values (p_user, p_type, p_title, p_body, p_app);
$$;
create or replace function public._log_review(p_app uuid, p_action public.review_action, p_from public.application_status, p_to public.application_status, p_reason text)
returns void language sql security definer set search_path = public as $$
  insert into public.business_application_reviews (application_id, actor_id, action, from_status, to_status, reason)
  values (p_app, auth.uid(), p_action, p_from, p_to, p_reason);
$$;
revoke all on function public._notify(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public._log_review(uuid, public.review_action, public.application_status, public.application_status, text) from public, anon, authenticated;

-- ───────────────────────── applicant workflow ─────────────────────────
-- Creates a draft. If p_previous is given (a rejected/approved application of the same user), its details are copied.
create or replace function public.start_application(p_previous uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_prev public.business_applications;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  perform set_config('hygieia.workflow', 'on', true);
  if exists (select 1 from public.business_applications where applicant_id = auth.uid()
              and status in ('draft','submitted','under_review','info_required')) then
    raise exception 'You already have an application in progress.';
  end if;
  if p_previous is not null then
    select * into v_prev from public.business_applications where id = p_previous and applicant_id = auth.uid();
    if not found then raise exception 'previous application not found'; end if;
    if v_prev.status not in ('rejected','approved') then raise exception 'You can only reuse a rejected or approved application.'; end if;
  end if;
  insert into public.business_applications (applicant_id, previous_application_id,
      legal_name, applicant_email, applicant_phone, applicant_city, applicant_province, applicant_role,
      business_name, category_slugs, description, street_address, barangay, city_municipality, province, region,
      business_phone, business_email, social_links, website, business_type, team_size, services_offered,
      monthly_appointments_estimate, operating_hours)
  values (auth.uid(), p_previous,
      v_prev.legal_name, v_prev.applicant_email, v_prev.applicant_phone, v_prev.applicant_city, v_prev.applicant_province, v_prev.applicant_role,
      case when v_prev.status = 'approved' then null else v_prev.business_name end,   -- a new business needs its own name
      coalesce(v_prev.category_slugs, '{}'), v_prev.description, v_prev.street_address, v_prev.barangay, v_prev.city_municipality, v_prev.province, v_prev.region,
      v_prev.business_phone, v_prev.business_email, coalesce(v_prev.social_links, '{}'), v_prev.website, v_prev.business_type, v_prev.team_size,
      coalesce(v_prev.services_offered, '{}'), v_prev.monthly_appointments_estimate, v_prev.operating_hours)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.submit_application(p_id uuid)
returns public.application_status language plpgsql security definer set search_path = public as $$
declare a public.business_applications; v_missing text[]; v_h jsonb; v_from public.application_status;
begin
  perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id and applicant_id = auth.uid() for update;
  if not found then raise exception 'application not found'; end if;
  if a.status not in ('draft','info_required') then raise exception 'This application can no longer be edited or submitted.'; end if;

  if coalesce(btrim(a.legal_name),'') = '' or coalesce(btrim(a.applicant_email),'') = '' or a.applicant_phone is null
     or coalesce(btrim(a.applicant_city),'') = '' or coalesce(btrim(a.applicant_province),'') = '' or a.applicant_role is null then
    raise exception 'Please complete the applicant information (step 1).';
  end if;
  if coalesce(btrim(a.business_name),'') = '' or coalesce(btrim(a.description),'') = '' or coalesce(btrim(a.street_address),'') = ''
     or coalesce(btrim(a.city_municipality),'') = '' or coalesce(btrim(a.province),'') = '' or coalesce(btrim(a.region),'') = ''
     or a.business_phone is null or cardinality(a.category_slugs) = 0 then
    raise exception 'Please complete the business information (step 2).';
  end if;
  if a.business_type is null or a.team_size is null or cardinality(a.services_offered) = 0 or a.operating_hours is null then
    raise exception 'Please complete the business details (step 3).';
  end if;
  if jsonb_typeof(a.operating_hours) <> 'array' or jsonb_array_length(a.operating_hours) <> 7 then
    raise exception 'Operating hours must cover all seven days.';
  end if;
  for v_h in select * from jsonb_array_elements(a.operating_hours) loop
    if not coalesce((v_h->>'is_closed')::boolean, false) then
      if (v_h->>'opens') is null or (v_h->>'closes') is null or (v_h->>'closes')::time <= (v_h->>'opens')::time then
        raise exception 'Operating hours are invalid for weekday %.', v_h->>'weekday';
      end if;
    end if;
  end loop;
  if a.terms_accepted_at is null or a.privacy_accepted_at is null then
    raise exception 'You must accept the business terms and privacy policy.';
  end if;

  select coalesce(array_agg(r.label order by r.sort_order), '{}') into v_missing
    from public.business_verification_requirements r
   where r.business_type = a.business_type and r.is_active and r.is_required
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = r.doc_type);
  if a.applicant_role = 'authorized_representative'
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = 'proof_of_authority') then
    v_missing := array_append(v_missing, 'Proof of authorization to represent the business'::text);
  end if;
  if cardinality(v_missing) > 0 then
    raise exception 'Missing required documents: %', array_to_string(v_missing, ', ');
  end if;

  v_from := a.status;
  update public.business_applications set status = 'submitted', submitted_at = now(), requested_info = null where id = a.id;
  perform public._log_review(a.id, case when v_from = 'info_required' then 'info_provided'::public.review_action else 'submitted'::public.review_action end, v_from, 'submitted', null);
  perform public._notify(a.applicant_id, 'application_submitted', 'Application received', 'Your business application has been received.', a.id);
  return 'submitted';
end $$;

-- ───────────────────────── admin workflow ─────────────────────────
create or replace function public._require_admin() returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'forbidden'; end if; end $$;
revoke all on function public._require_admin() from public, anon, authenticated;

create or replace function public.admin_start_review(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status <> 'submitted' then raise exception 'Only submitted applications can enter review.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'under_review', reviewer_id = auth.uid(), review_started_at = now() where id = p_id;
  perform public._log_review(p_id, 'review_started', a.status, 'under_review', null);
  perform public._notify(a.applicant_id, 'application_under_review', 'Application under review', 'Our team is reviewing your application.', p_id);
end $$;

create or replace function public.admin_request_info(p_id uuid, p_message text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if coalesce(btrim(p_message),'') = '' then raise exception 'Describe the information you need.'; end if;
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review') then raise exception 'Information can only be requested on an open application.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'info_required', requested_info = p_message, reviewer_id = auth.uid(), reviewed_at = now() where id = p_id;
  perform public._log_review(p_id, 'info_requested', a.status, 'info_required', p_message);
  perform public._notify(a.applicant_id, 'application_info_required', 'More information needed', 'We need additional information before we can approve your business account.', p_id);
end $$;

create or replace function public.admin_reject_application(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required to reject an application.'; end if;
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review','info_required') then raise exception 'This application cannot be rejected in its current state.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'rejected', decision_reason = p_reason, reviewer_id = auth.uid(), reviewed_at = now() where id = p_id;
  perform public._log_review(p_id, 'rejected', a.status, 'rejected', p_reason);
  perform public._notify(a.applicant_id, 'application_rejected', 'Application not approved', 'Unfortunately, your application was not approved. You can review the reason and contact support if you have questions.', p_id);
end $$;

-- Approval is the ONLY way a business (and its owner membership) comes into existence.
create or replace function public.admin_approve_application(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.business_applications; v_biz uuid; v_slug text; v_plan uuid;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review') then raise exception 'Only submitted or in-review applications can be approved.'; end if;
  if a.business_id is not null then raise exception 'This application already created a business.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot approve your own application.'; end if;

  v_slug := trim(both '-' from lower(regexp_replace(a.business_name, '[^a-zA-Z0-9]+', '-', 'g')));
  if v_slug = '' then v_slug := 'business'; end if;
  v_slug := v_slug || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 5);

  insert into public.businesses (slug, name, description, phone, email, region, province, city_municipality, barangay, street_address, is_published, created_by)
  values (v_slug, a.business_name, a.description, a.business_phone, a.business_email, a.region, a.province, a.city_municipality, a.barangay, a.street_address, false, a.applicant_id)
  returning id into v_biz;

  insert into public.business_members (business_id, user_id, role) values (v_biz, a.applicant_id, 'owner');
  select id into v_plan from public.plans where code = 'free';
  if v_plan is not null then insert into public.subscriptions (business_id, plan_id, status) values (v_biz, v_plan, 'active'); end if;
  insert into public.business_category_links (business_id, category_id)
    select v_biz, c.id from public.business_categories c where c.slug = any(a.category_slugs);
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed)
    select v_biz, (h->>'weekday')::smallint, nullif(h->>'opens','')::time, nullif(h->>'closes','')::time, coalesce((h->>'is_closed')::boolean, false)
      from jsonb_array_elements(a.operating_hours) h;

  update public.business_applications set status = 'approved', reviewer_id = auth.uid(), reviewed_at = now(), approved_at = now(), business_id = v_biz, decision_reason = null where id = p_id;
  perform public._log_review(p_id, 'approved', a.status, 'approved', null);
  perform public._notify(a.applicant_id, 'application_approved', 'Business account approved', 'Congratulations! Your business account has been approved. You can now set up your HYGIEIA Business Workspace.', p_id);
  return v_biz;
end $$;

create or replace function public.admin_suspend_business(p_business uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications; r record;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required.'; end if;
  update public.businesses set status = 'suspended', is_published = false, suspension_reason = p_reason, suspended_at = now() where id = p_business and status = 'active';
  if not found then raise exception 'Business not found or already suspended.'; end if;
  for a in select * from public.business_applications where business_id = p_business loop
    update public.business_applications set status = 'suspended', suspended_at = now(), decision_reason = p_reason where id = a.id;
    perform public._log_review(a.id, 'suspended', a.status, 'suspended', p_reason);
  end loop;
  for r in select user_id from public.business_members where business_id = p_business and role in ('owner','manager') loop
    perform public._notify(r.user_id, 'business_suspended', 'Business account suspended', 'Your business account has been suspended. ' || p_reason, null);
  end loop;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details) values (auth.uid(), 'suspend_business', 'business', p_business, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.admin_reinstate_business(p_business uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications; r record;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  update public.businesses set status = 'active', suspension_reason = null, suspended_at = null where id = p_business and status = 'suspended';
  if not found then raise exception 'Business is not suspended.'; end if;
  for a in select * from public.business_applications where business_id = p_business and status = 'suspended' loop
    update public.business_applications set status = 'approved', suspended_at = null, decision_reason = null where id = a.id;
    perform public._log_review(a.id, 'reinstated', 'suspended', 'approved', null);
  end loop;
  for r in select user_id from public.business_members where business_id = p_business and role in ('owner','manager') loop
    perform public._notify(r.user_id, 'business_reinstated', 'Business account reinstated', 'Your business account is active again.', null);
  end loop;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id) values (auth.uid(), 'reinstate_business', 'business', p_business);
end $$;

-- Change of ownership: admin-only, and the new owner must already hold an approved application.
create or replace function public.admin_transfer_ownership(p_business uuid, p_new_owner uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old uuid;
begin
  perform public._require_admin();
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required.'; end if;
  if not exists (select 1 from public.business_applications where applicant_id = p_new_owner and status = 'approved') then
    raise exception 'The new owner must have an approved business application.';
  end if;
  select user_id into v_old from public.business_members where business_id = p_business and role = 'owner' limit 1;
  update public.business_members set role = 'manager' where business_id = p_business and role = 'owner';
  insert into public.business_members (business_id, user_id, role) values (p_business, p_new_owner, 'owner')
    on conflict (business_id, user_id) do update set role = 'owner';
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'transfer_ownership', 'business', p_business, jsonb_build_object('from', v_old, 'to', p_new_owner, 'reason', p_reason));
  perform public._notify(p_new_owner, 'ownership_transferred', 'You are now an owner', 'You have been made the owner of a HYGIEIA business.', null);
  if v_old is not null then perform public._notify(v_old, 'ownership_transferred', 'Ownership changed', 'You are no longer the owner of a HYGIEIA business. ' || p_reason, null); end if;
end $$;

-- Abandoned drafts: returns file paths so the caller can delete the stored objects too.
create or replace function public.admin_purge_abandoned_drafts(p_days integer default 30)
returns table (storage_path text) language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  create temp table _purged on commit drop as
    select d.storage_path from public.business_application_documents d join public.business_applications a on a.id = d.application_id
     where a.status = 'draft' and a.last_activity_at < now() - make_interval(days => p_days);
  delete from public.business_applications where status = 'draft' and last_activity_at < now() - make_interval(days => p_days);
  insert into public.admin_audit_log (admin_id, action, target_type, details) values (auth.uid(), 'purge_abandoned_drafts', 'application', jsonb_build_object('days', p_days));
  return query select * from _purged;
end $$;

-- ───────────────────────── staff invitations ─────────────────────────
create table if not exists public.business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email citext not null,
  role public.business_role not null default 'staff' check (role in ('manager','staff')),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.business_invitations enable row level security;
create policy invitations_read on public.business_invitations for select using (
  public.has_business_role(business_id, array['owner','manager']::public.business_role[])
  or email = (auth.jwt() ->> 'email')::citext);

create or replace function public.invite_staff(p_business uuid, p_email text, p_role public.business_role default 'staff')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the business owner can invite staff.'; end if;
  if p_role not in ('manager','staff') then raise exception 'Invitations can only grant manager or staff roles.'; end if;
  insert into public.business_invitations (business_id, email, role, invited_by) values (p_business, p_email, p_role, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.accept_invitation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.business_invitations;
begin
  select * into i from public.business_invitations where id = p_id for update;
  if not found or i.status <> 'pending' or i.expires_at < now() then raise exception 'This invitation is no longer valid.'; end if;
  if i.email <> (auth.jwt() ->> 'email')::citext then raise exception 'This invitation was sent to a different email address.'; end if;
  if not exists (select 1 from public.businesses where id = i.business_id and status = 'active') then raise exception 'This business is not active.'; end if;
  insert into public.business_members (business_id, user_id, role) values (i.business_id, auth.uid(), i.role) on conflict (business_id, user_id) do nothing;
  update public.business_invitations set status = 'accepted' where id = p_id;
end $$;

create or replace function public.revoke_invitation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.business_invitations set status = 'revoked'
   where id = p_id and status = 'pending' and public.has_business_role(business_id, array['owner']::public.business_role[]);
  if not found then raise exception 'Invitation not found.'; end if;
end $$;

-- grants: workflow functions are callable by signed-in users; each checks its own authorization.
do $$ declare f text; begin
  foreach f in array array[
    'start_application(uuid)','submit_application(uuid)','admin_start_review(uuid)','admin_request_info(uuid,text)',
    'admin_reject_application(uuid,text)','admin_approve_application(uuid)','admin_suspend_business(uuid,text)',
    'admin_reinstate_business(uuid)','admin_transfer_ownership(uuid,uuid,text)','admin_purge_abandoned_drafts(integer)',
    'invite_staff(uuid,text,public.business_role)','accept_invitation(uuid)','revoke_invitation(uuid)','is_admin()','is_super_admin()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- RLS policies call these for signed-out visitors too; they just return false.
grant execute on function public.is_admin() to anon;
grant execute on function public.is_super_admin() to anon;

-- Admins may also read business data for review/suspension screens.
create policy bm_admin_read on public.business_members for select using (public.is_admin());

-- ───────────────────────── private document storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-documents', 'application-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp','image/heic'];

create policy appdocs_read on storage.objects for select to authenticated using (
  bucket_id = 'application-documents' and (public.is_admin() or exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1] and a.applicant_id = auth.uid())));
create policy appdocs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'application-documents' and exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1]
       and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));
create policy appdocs_delete on storage.objects for delete to authenticated using (
  bucket_id = 'application-documents' and (public.is_admin() or exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1]
       and a.applicant_id = auth.uid() and a.status in ('draft','info_required'))));


-- ============================================================
-- 20261127000006_fix_admin_helper_grants.sql
-- ============================================================

-- Fix: RLS policies on businesses/applications call is_admin(); signed-out visitors (anon) must be able to
-- evaluate it (it simply returns false) or public discovery fails with "permission denied for function".
grant execute on function public.is_admin() to anon;
grant execute on function public.is_super_admin() to anon;


-- ============================================================
-- 20261127000007_fix_submit_missing_docs.sql
-- ============================================================

-- Fix: text[] || unknown-literal raised "malformed array literal" when an authorized representative
-- was missing both standard documents and proof of authority. Use array_append with an explicit text cast.
create or replace function public.submit_application(p_id uuid)
returns public.application_status language plpgsql security definer set search_path = public as $$
declare a public.business_applications; v_missing text[]; v_h jsonb; v_from public.application_status;
begin
  perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id and applicant_id = auth.uid() for update;
  if not found then raise exception 'application not found'; end if;
  if a.status not in ('draft','info_required') then raise exception 'This application can no longer be edited or submitted.'; end if;

  if coalesce(btrim(a.legal_name),'') = '' or coalesce(btrim(a.applicant_email),'') = '' or a.applicant_phone is null
     or coalesce(btrim(a.applicant_city),'') = '' or coalesce(btrim(a.applicant_province),'') = '' or a.applicant_role is null then
    raise exception 'Please complete the applicant information (step 1).';
  end if;
  if coalesce(btrim(a.business_name),'') = '' or coalesce(btrim(a.description),'') = '' or coalesce(btrim(a.street_address),'') = ''
     or coalesce(btrim(a.city_municipality),'') = '' or coalesce(btrim(a.province),'') = '' or coalesce(btrim(a.region),'') = ''
     or a.business_phone is null or cardinality(a.category_slugs) = 0 then
    raise exception 'Please complete the business information (step 2).';
  end if;
  if a.business_type is null or a.team_size is null or cardinality(a.services_offered) = 0 or a.operating_hours is null then
    raise exception 'Please complete the business details (step 3).';
  end if;
  if jsonb_typeof(a.operating_hours) <> 'array' or jsonb_array_length(a.operating_hours) <> 7 then
    raise exception 'Operating hours must cover all seven days.';
  end if;
  for v_h in select * from jsonb_array_elements(a.operating_hours) loop
    if not coalesce((v_h->>'is_closed')::boolean, false) then
      if (v_h->>'opens') is null or (v_h->>'closes') is null or (v_h->>'closes')::time <= (v_h->>'opens')::time then
        raise exception 'Operating hours are invalid for weekday %.', v_h->>'weekday';
      end if;
    end if;
  end loop;
  if a.terms_accepted_at is null or a.privacy_accepted_at is null then
    raise exception 'You must accept the business terms and privacy policy.';
  end if;

  select coalesce(array_agg(r.label order by r.sort_order), '{}') into v_missing
    from public.business_verification_requirements r
   where r.business_type = a.business_type and r.is_active and r.is_required
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = r.doc_type);
  if a.applicant_role = 'authorized_representative'
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = 'proof_of_authority') then
    v_missing := array_append(v_missing, 'Proof of authorization to represent the business'::text);
  end if;
  if cardinality(v_missing) > 0 then
    raise exception 'Missing required documents: %', array_to_string(v_missing, ', ');
  end if;

  v_from := a.status;
  update public.business_applications set status = 'submitted', submitted_at = now(), requested_info = null where id = a.id;
  perform public._log_review(a.id, case when v_from = 'info_required' then 'info_provided'::public.review_action else 'submitted'::public.review_action end, v_from, 'submitted', null);
  perform public._notify(a.applicant_id, 'application_submitted', 'Application received', 'Your business application has been received.', a.id);
  return 'submitted';
end $$;

grant execute on function public.submit_application(uuid) to authenticated;


-- ============================================================
-- 20261127000008_instant_booking.sql
-- ============================================================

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


-- ============================================================
-- 20261127000009_multi_staff.sql
-- ============================================================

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


-- ============================================================
-- 20261127000010_remove_professional.sql
-- ============================================================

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


-- ============================================================
-- 20261127000011_staff_removal_workflow.sql
-- ============================================================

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


-- ============================================================
-- 20261127000012_business_map.sql
-- ============================================================

-- ═════════════════════════ Business map discovery & location privacy ═════════════════════════
-- Reuses businesses.latitude / longitude / street_address / barangay / city_municipality / province.
-- Adds: formatted_address, location_visibility, is_home_based. Public coordinates are NEVER read from the table directly:
-- the exact address columns are made private (column privileges) and exposed only through the functions below.

alter table public.businesses
  add column if not exists formatted_address text,
  add column if not exists location_visibility text not null default 'hidden',
  add column if not exists is_home_based boolean not null default false,
  add column if not exists location_updated_at timestamptz;

alter table public.businesses drop constraint if exists businesses_location_visibility_check;
alter table public.businesses add constraint businesses_location_visibility_check check (location_visibility in ('exact','approximate','after_booking','hidden'));
alter table public.businesses drop constraint if exists businesses_location_needs_pin;
alter table public.businesses add constraint businesses_location_needs_pin check (location_visibility in ('hidden','after_booking') or (latitude is not null and longitude is not null));
alter table public.businesses drop constraint if exists businesses_coords_range;
alter table public.businesses add constraint businesses_coords_range check ((latitude is null or latitude between -90 and 90) and (longitude is null or longitude between -180 and 180));

-- Home-based businesses (from their approved application) are flagged so the privacy options apply.
update public.businesses b set is_home_based = true
  from public.business_applications a where a.business_id = b.id and a.business_type = 'home_based';

-- Efficient viewport / radius queries: bounding box on a btree, only for businesses that opted in to a public pin.
create index if not exists businesses_public_geo_idx on public.businesses (latitude, longitude)
  where is_published and status = 'active' and location_visibility in ('exact','approximate') and latitude is not null and longitude is not null;

-- ───────── column privileges: the exact address is not publicly selectable ─────────
revoke select on public.businesses from anon, authenticated;
grant select (id, slug, name, tagline, description, cover_image_url, logo_url, phone, email, region, province, city_municipality, barangay,
              price_tier, timezone, is_published, is_verified, created_by, created_at, updated_at, status, suspended_at, location_visibility, is_home_based)
  on public.businesses to anon, authenticated;

-- ───────── helpers ─────────
-- Public coordinates for a business: exact, or a deterministic offset of 300–600 m (cannot be averaged out by repeated requests).
create or replace function public._public_pin(p_lat double precision, p_lng double precision, p_vis text, p_id uuid)
returns table (lat double precision, lng double precision) language sql immutable as $$
  select case p_vis when 'exact' then p_lat
           when 'approximate' then p_lat + (300 + abs(hashtext(p_id::text)) % 300) * cos(radians((abs(hashtext(p_id::text || 'b')) % 360)::double precision)) / 111320.0 end,
         case p_vis when 'exact' then p_lng
           when 'approximate' then p_lng + (300 + abs(hashtext(p_id::text)) % 300) * sin(radians((abs(hashtext(p_id::text || 'b')) % 360)::double precision)) / (111320.0 * greatest(cos(radians(p_lat)), 0.01)) end
   where p_vis in ('exact','approximate') and p_lat is not null and p_lng is not null;
$$;

-- ───────── nearby / filtered discovery (used by BOTH list and map views) ─────────
drop function if exists public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer);
create or replace function public.nearby_businesses(
  p_q text default null, p_category text default null, p_min_price integer default null, p_max_price integer default null, p_min_rating numeric default null,
  p_open_now boolean default false, p_available_days integer default 0,
  p_center_lat double precision default null, p_center_lng double precision default null, p_radius_km double precision default null,
  p_min_lat double precision default null, p_min_lng double precision default null, p_max_lat double precision default null, p_max_lng double precision default null,
  p_require_pin boolean default false, p_sort text default 'name', p_limit integer default 30, p_offset integer default 0)
returns table (id uuid, slug text, name text, tagline text, logo_url text, cover_image_url text, city_municipality text, barangay text, category_slugs text[],
               min_price_minor integer, avg_rating numeric, review_count bigint, is_verified boolean, pin_lat double precision, pin_lng double precision,
               distance_km double precision, open_now boolean, today_opens text, today_closes text, location_visibility text, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Asia/Manila';
  v_wd int := extract(dow from v_now); v_t time := v_now::time;
  v_lat0 double precision := p_min_lat; v_lat1 double precision := p_max_lat; v_lng0 double precision := p_min_lng; v_lng1 double precision := p_max_lng;
  v_lim int := least(greatest(coalesce(p_limit, 30), 1), 100); v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if coalesce(p_available_days, 0) > 0 and auth.uid() is null then raise exception 'sign_in_required'; end if;
  p_available_days := least(coalesce(p_available_days, 0), 14);
  if p_center_lat is not null and p_center_lng is not null and p_radius_km is not null then
    v_lat0 := coalesce(v_lat0, p_center_lat - p_radius_km / 111.32); v_lat1 := coalesce(v_lat1, p_center_lat + p_radius_km / 111.32);
    v_lng0 := coalesce(v_lng0, p_center_lng - p_radius_km / (111.32 * greatest(cos(radians(p_center_lat)), 0.01)));
    v_lng1 := coalesce(v_lng1, p_center_lng + p_radius_km / (111.32 * greatest(cos(radians(p_center_lat)), 0.01)));
  end if;

  return query
  with base as (
    select b.id, b.slug::text as slug, b.name, b.tagline, b.logo_url, b.cover_image_url, b.city_municipality, b.barangay, b.is_verified, b.location_visibility,
           pin.lat as pin_lat, pin.lng as pin_lng,
           coalesce((select array_agg(c.slug) from public.business_category_links l join public.business_categories c on c.id = l.category_id where l.business_id = b.id), '{}') as category_slugs,
           (select min(s.price_minor) from public.services s where s.business_id = b.id and s.is_active)::int as min_price,
           coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id), 0) as avg_rating,
           (select count(*) from public.reviews r where r.business_id = b.id) as review_count,
           (select h.opens from public.business_hours h where h.business_id = b.id and h.weekday = v_wd and not h.is_closed limit 1) as opens,
           (select h.closes from public.business_hours h where h.business_id = b.id and h.weekday = v_wd and not h.is_closed limit 1) as closes
      from public.businesses b
      left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true
     where b.is_published and b.status = 'active'
       and (v_lat0 is null or (b.latitude between v_lat0 - 0.01 and v_lat1 + 0.01 and b.longitude between v_lng0 - 0.01 and v_lng1 + 0.01))
  ), scored as (
    select base.*,
           (base.opens is not null and v_t >= base.opens and v_t < base.closes
              and not exists (select 1 from public.blocked_dates d where d.business_id = base.id and d.staff_id is null and now() >= d.starts_at and now() < d.ends_at)) as is_open,
           case when p_center_lat is not null and base.pin_lat is not null then
             2 * 6371 * asin(sqrt(least(1, power(sin(radians(base.pin_lat - p_center_lat) / 2), 2) + cos(radians(p_center_lat)) * cos(radians(base.pin_lat)) * power(sin(radians(base.pin_lng - p_center_lng) / 2), 2)))) end as dist
      from base
  ), filtered as (
    select * from scored s
     where (p_q is null or p_q = '' or s.name ilike '%' || p_q || '%' or coalesce(s.city_municipality, '') ilike '%' || p_q || '%' or coalesce(s.barangay, '') ilike '%' || p_q || '%' or coalesce(s.tagline, '') ilike '%' || p_q || '%')
       and (p_category is null or p_category = any (s.category_slugs))
       and (p_min_price is null or s.min_price >= p_min_price) and (p_max_price is null or s.min_price <= p_max_price)
       and (p_min_rating is null or s.avg_rating >= p_min_rating)
       and (not coalesce(p_open_now, false) or s.is_open)
       and (not coalesce(p_require_pin, false) or s.pin_lat is not null)
       and (v_lat0 is null or (s.pin_lat is not null and s.pin_lat between v_lat0 and v_lat1 and s.pin_lng between v_lng0 and v_lng1))
       and (p_radius_km is null or p_center_lat is null or (s.dist is not null and s.dist <= p_radius_km))
       and (p_available_days = 0 or exists (
              select 1 from (select sv.id from public.services sv where sv.business_id = s.id and sv.is_active order by sv.price_minor limit 5) svc
               where exists (select 1 from generate_series(0, p_available_days - 1) dd
                              where exists (select 1 from public.get_available_slots(s.id, svc.id, v_now::date + dd, null)))))
  )
  select f.id, f.slug, f.name, f.tagline, f.logo_url, f.cover_image_url, f.city_municipality, f.barangay, f.category_slugs, coalesce(f.min_price, 0), f.avg_rating, f.review_count,
         f.is_verified, f.pin_lat, f.pin_lng, f.dist, f.is_open, substr(f.opens::text, 1, 5), substr(f.closes::text, 1, 5), f.location_visibility, count(*) over ()
    from filtered f
   order by (case when p_sort = 'distance' then f.dist end) asc nulls last,
            (case when p_sort = 'rating' then f.avg_rating end) desc nulls last,
            (case when p_sort = 'price_asc' then f.min_price end) asc nulls last,
            (case when p_sort = 'price_desc' then f.min_price end) desc nulls last,
            f.name asc, f.id
   limit v_lim offset v_off;
end $$;
revoke all on function public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer) from public;
grant execute on function public.nearby_businesses(text,text,integer,integer,numeric,boolean,integer,double precision,double precision,double precision,double precision,double precision,double precision,double precision,boolean,text,integer,integer) to anon, authenticated;

-- ───────── public location for one business profile (respects the owner's choice) ─────────
create or replace function public.business_public_location(p_slug text)
returns table (lat double precision, lng double precision, visibility text, label text, address text)
language sql stable security definer set search_path = public as $$
  select pin.lat, pin.lng, b.location_visibility,
         nullif(concat_ws(', ', b.barangay, b.city_municipality), ''),
         case when b.location_visibility = 'exact' then coalesce(b.formatted_address, nullif(concat_ws(', ', b.street_address, b.barangay, b.city_municipality), '')) end
    from public.businesses b left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true
   where b.slug = p_slug::citext and b.is_published and b.status = 'active';
$$;
revoke all on function public.business_public_location(text) from public;
grant execute on function public.business_public_location(text) to anon, authenticated;

-- ───────── the private (exact) location, for the business's own team ─────────
create or replace function public.get_business_location(p_business uuid)
returns table (latitude double precision, longitude double precision, formatted_address text, street_address text, barangay text, city_municipality text, province text, region text,
               location_visibility text, is_home_based boolean, pin_lat double precision, pin_lng double precision)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_business_member(p_business) then raise exception 'forbidden'; end if;
  return query select b.latitude, b.longitude, b.formatted_address, b.street_address, b.barangay, b.city_municipality, b.province, b.region, b.location_visibility, b.is_home_based, pin.lat, pin.lng
    from public.businesses b left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true where b.id = p_business;
end $$;
revoke all on function public.get_business_location(uuid) from public, anon;
grant execute on function public.get_business_location(uuid) to authenticated;

create or replace function public.set_business_location(
  p_business uuid, p_lat double precision, p_lng double precision, p_formatted text, p_street text, p_barangay text, p_city text, p_province text, p_region text,
  p_visibility text, p_home_based boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare b public.businesses; v_owner boolean;
begin
  if not public.has_perm(p_business, 'manage_business_settings') then raise exception 'forbidden'; end if;
  select * into b from public.businesses where id = p_business;
  if not found then raise exception 'not found'; end if;
  v_owner := public.has_business_role(p_business, array['owner']::public.business_role[]);
  if p_visibility not in ('exact','approximate','after_booking','hidden') then raise exception 'Choose a valid location visibility.'; end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Provide both latitude and longitude.'; end if;
  if p_lat is not null and (p_lat not between 4 and 22 or p_lng not between 116 and 128) then raise exception 'That pin is outside the Philippines.'; end if;
  if p_visibility in ('exact','approximate') and p_lat is null then raise exception 'Place a map pin before making your location public.'; end if;
  if p_home_based is not null and p_home_based is distinct from b.is_home_based and not v_owner then raise exception 'Only the owner can change the home-based setting.'; end if;
  -- A home address is only made public by the owner's explicit choice.
  if coalesce(p_home_based, b.is_home_based) and p_visibility in ('exact','approximate') and p_visibility is distinct from b.location_visibility and not v_owner then
    raise exception 'Only the owner can make a home-based location public.'; end if;
  update public.businesses set latitude = p_lat, longitude = p_lng, formatted_address = nullif(trim(p_formatted), ''), street_address = nullif(trim(p_street), ''),
         barangay = nullif(trim(p_barangay), ''), city_municipality = nullif(trim(p_city), ''), province = nullif(trim(p_province), ''), region = nullif(trim(p_region), ''),
         location_visibility = p_visibility, is_home_based = coalesce(p_home_based, is_home_based), location_updated_at = now()
   where id = p_business;
end $$;
revoke all on function public.set_business_location(uuid,double precision,double precision,text,text,text,text,text,text,text,boolean) from public, anon;
grant execute on function public.set_business_location(uuid,double precision,double precision,text,text,text,text,text,text,text,boolean) to authenticated;

-- ───────── location of a business you booked with (shared after booking) ─────────
create or replace function public.booking_location(p_appointment uuid)
returns table (latitude double precision, longitude double precision, address text)
language sql stable security definer set search_path = public as $$
  select b.latitude, b.longitude, coalesce(b.formatted_address, nullif(concat_ws(', ', b.street_address, b.barangay, b.city_municipality), ''))
    from public.appointments a join public.businesses b on b.id = a.business_id
   where a.id = p_appointment and a.status in ('confirmed','pending_payment','completed')
     and (a.customer_user_id = auth.uid() or public.is_business_member(a.business_id));
$$;
revoke all on function public.booking_location(uuid) from public, anon;
grant execute on function public.booking_location(uuid) to authenticated;


-- ============================================================
-- 20261128000001_inspiration_publish.sql
-- ============================================================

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


-- ============================================================
-- 20261128000002_inspiration_discovery.sql
-- ============================================================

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


-- ============================================================
-- 20261128000003_inspiration_boards.sql
-- ============================================================

-- Inspiration Phase 3: customer boards, saves and PRIVATE reference uploads. Everything is owner-only by RLS; boards default to private.

create table if not exists public.customer_references (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  storage_path text not null unique,
  title text, description text,
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  privacy_status text not null default 'private' check (privacy_status in ('private')),   -- sharing with a business is added with booking attachment
  created_at timestamptz not null default now()
);
create index if not exists customer_references_user_idx on public.customer_references (user_id, created_at desc);
alter table public.customer_references enable row level security;
create policy customer_references_own on public.customer_references for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and storage_path like auth.uid()::text || '/%');

create table if not exists public.inspiration_boards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  visibility text not null default 'private' check (visibility in ('private','link')),
  share_token uuid not null default gen_random_uuid(),
  is_default boolean not null default false,
  cover_item_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists inspiration_boards_default_idx on public.inspiration_boards (user_id) where is_default;
create unique index if not exists inspiration_boards_token_idx on public.inspiration_boards (share_token);
create index if not exists inspiration_boards_user_idx on public.inspiration_boards (user_id, updated_at desc);
create trigger inspiration_boards_updated before update on public.inspiration_boards for each row execute function public.set_updated_at();
alter table public.inspiration_boards enable row level security;
create policy inspiration_boards_own on public.inspiration_boards for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.inspiration_board_items (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.inspiration_boards(id) on delete cascade,
  post_id uuid references public.inspiration_media(id) on delete cascade,
  reference_id uuid references public.customer_references(id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (reference_id is null)),
  unique (board_id, post_id), unique (board_id, reference_id)
);
create index if not exists inspiration_board_items_board_idx on public.inspiration_board_items (board_id, position);
create index if not exists inspiration_board_items_post_idx on public.inspiration_board_items (post_id);
alter table public.inspiration_boards add constraint inspiration_boards_cover_fk
  foreign key (cover_item_id) references public.inspiration_board_items(id) on delete set null;
alter table public.inspiration_board_items enable row level security;
create policy inspiration_board_items_own on public.inspiration_board_items for all
  using (exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid()))
  with check (
    exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid())
    -- only PUBLISHED portfolio posts of published businesses can be saved; references must be the saver's own
    and (post_id is null or exists (select 1 from public.inspiration_media m where m.id = post_id and m.status = 'published' and public.is_published_business(m.business_id)))
    and (reference_id is null or exists (select 1 from public.customer_references r where r.id = reference_id and r.user_id = auth.uid())));

-- ───────── abuse limits ─────────
create or replace function public._inspiration_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'inspiration_boards' then
    if (select count(*) from public.inspiration_boards where user_id = new.user_id) >= 50 then raise exception 'You can have up to 50 boards.'; end if;
  elsif tg_table_name = 'inspiration_board_items' then
    if (select count(*) from public.inspiration_board_items where board_id = new.board_id) >= 500 then raise exception 'A board can hold up to 500 items.'; end if;
  elsif tg_table_name = 'customer_references' then
    if (select count(*) from public.customer_references where user_id = new.user_id) >= 200 then raise exception 'You have reached the limit of 200 saved references.'; end if;
    if (select count(*) from public.customer_references where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
      raise exception 'Too many uploads in the last hour. Please try again later.'; end if;
  end if;
  return new;
end $$;
create trigger inspiration_boards_limit before insert on public.inspiration_boards for each row execute function public._inspiration_limits();
create trigger inspiration_items_limit before insert on public.inspiration_board_items for each row execute function public._inspiration_limits();
create trigger customer_references_limit before insert on public.customer_references for each row execute function public._inspiration_limits();

-- ───────── RPCs (invoker: RLS applies) ─────────
-- One-tap save: into the chosen board, or the caller's default "Saved" board (created on first use).
create or replace function public.save_post_to_board(p_post uuid, p_board uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_board uuid := p_board;
begin
  if auth.uid() is null then raise exception 'Sign in to save inspiration.'; end if;
  if v_board is null then
    select id into v_board from public.inspiration_boards where user_id = auth.uid() and is_default;
    if v_board is null then insert into public.inspiration_boards (title, is_default) values ('Saved', true) returning id into v_board; end if;
  end if;
  insert into public.inspiration_board_items (board_id, post_id, position)
    values (v_board, p_post, coalesce((select max(position) + 1 from public.inspiration_board_items where board_id = v_board), 0))
    on conflict (board_id, post_id) do nothing;
  update public.inspiration_boards set updated_at = now() where id = v_board;
  return v_board;
end $$;

create or replace function public.reorder_board_items(p_board uuid, p_ids uuid[]) returns void
language sql security invoker set search_path = public as $$
  update public.inspiration_board_items i set position = o.ord - 1
    from unnest(p_ids) with ordinality as o(id, ord) where i.id = o.id and i.board_id = p_board;
$$;

-- Switching to a shareable link issues a NEW token each time, so old links stop working.
create or replace function public.set_board_visibility(p_board uuid, p_visibility text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_token uuid;
begin
  if p_visibility not in ('private','link') then raise exception 'invalid visibility'; end if;
  update public.inspiration_boards set visibility = p_visibility,
         share_token = case when p_visibility = 'link' then gen_random_uuid() else share_token end
   where id = p_board and user_id = auth.uid() returning share_token into v_token;
  if not found then raise exception 'Board not found.'; end if;
  return v_token;
end $$;

-- The owner's board contents. Posts that were unpublished since saving come back as available = false (no image/details leak).
create or replace function public.get_board_items(p_board uuid)
returns table (item_id uuid, pos integer, post_id uuid, available boolean, image_url text, title text, business_name text, business_slug text,
               reference_id uuid, reference_path text, reference_title text)
language sql stable security invoker set search_path = public as $$
  select i.id, i.position, i.post_id, (i.reference_id is not null or p.id is not null),
         p.image_url, coalesce(p.title, p.caption), b.name, b.slug, i.reference_id, r.storage_path, r.title
    from public.inspiration_board_items i
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
    left join public.customer_references r on r.id = i.reference_id
   where i.board_id = p_board
   order by i.position, i.created_at;
$$;

-- Public read of a link-shared board: PUBLISHED posts only. Customer references are never exposed through a link.
create or replace function public.get_shared_board(p_token uuid)
returns table (board_title text, board_description text, post_id uuid, image_url text, title text, business_name text, business_slug text)
language sql stable security definer set search_path = public as $$
  select bd.title, bd.description, p.id, p.image_url, coalesce(p.title, p.caption), b.name, b.slug
    from public.inspiration_boards bd
    left join public.inspiration_board_items i on i.board_id = bd.id and i.post_id is not null
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
   where bd.share_token = p_token and bd.visibility = 'link' and (i.id is null or (p.id is not null and b.id is not null))
   order by i.position;
$$;
grant execute on function public.save_post_to_board(uuid,uuid), public.reorder_board_items(uuid,uuid[]), public.set_board_visibility(uuid,text),
  public.get_board_items(uuid) to authenticated;
revoke execute on function public.save_post_to_board(uuid,uuid), public.reorder_board_items(uuid,uuid[]), public.set_board_visibility(uuid,text),
  public.get_board_items(uuid) from anon, public;
grant execute on function public.get_shared_board(uuid) to anon, authenticated;

-- ───────── private storage for customer references ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-references', 'customer-references', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy customer_refs_read on storage.objects for select to authenticated
  using (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);
create policy customer_refs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);
create policy customer_refs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);


-- ============================================================
-- 20261128000004_portfolio_management.sql
-- ============================================================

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


-- ============================================================
-- 20261128000005_portfolio_approval.sql
-- ============================================================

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


-- ============================================================
-- 20261128000006_inspiration_embeddings.sql
-- ============================================================

-- OpenCLIP visual search: embeddings table (doubles as the job queue), automatic queueing, worker RPCs and search RPCs.
-- Business, staff, service and category are NOT copied here; they are joined from inspiration_media so they can never go stale.

create extension if not exists vector with schema extensions;

create table if not exists public.inspiration_embeddings (
  media_id        uuid primary key references public.inspiration_media(id) on delete cascade,
  model           text not null default 'ViT-B-32',
  pretrained      text not null default 'laion2b_s34b_b79k',
  dim             integer not null default 512,
  embedding       extensions.vector(512),
  image_sha256    text,
  status          text not null default 'pending' check (status in ('pending','processing','ready','failed')),
  attempts        integer not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  locked_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint inspiration_embeddings_ready_chk check (status <> 'ready' or embedding is not null)
);
create index if not exists inspiration_embeddings_queue_idx on public.inspiration_embeddings (next_attempt_at) where status in ('pending','processing');
create index if not exists inspiration_embeddings_sha_idx on public.inspiration_embeddings (image_sha256, model, pretrained) where status = 'ready';
create index if not exists inspiration_embeddings_hnsw on public.inspiration_embeddings using hnsw (embedding extensions.vector_cosine_ops) where status = 'ready';

-- Only the service role (the Python worker) touches this table directly. Clients go through the search RPCs.
alter table public.inspiration_embeddings enable row level security;
revoke all on public.inspiration_embeddings from anon, authenticated;

-- Queue a job whenever a post is created or its image changes. Uploads are never blocked: this only writes a small row.
create or replace function public._queue_embedding() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.media_type is distinct from 'image' or new.image_url is null then return new; end if;
  if tg_op = 'UPDATE' and new.image_url is not distinct from old.image_url then return new; end if;
  insert into public.inspiration_embeddings (media_id, status) values (new.id, 'pending')
  on conflict (media_id) do update
    set status = 'pending', embedding = null, image_sha256 = null, attempts = 0, last_error = null,
        next_attempt_at = now(), locked_at = null, updated_at = now();
  return new;
end $$;
drop trigger if exists inspiration_media_embed on public.inspiration_media;
create trigger inspiration_media_embed after insert or update of image_url on public.inspiration_media
  for each row execute function public._queue_embedding();

-- Backfill existing images.
insert into public.inspiration_embeddings (media_id)
select id from public.inspiration_media where media_type = 'image' and image_url is not null
on conflict (media_id) do nothing;

-- ---------------------------------------------------------------- worker RPCs (service role only)
create or replace function public.claim_embedding_jobs(p_limit integer default 5)
returns table (media_id uuid, image_url text, attempts integer)
language sql security definer set search_path = public as $$
  with picked as (
    select e.media_id from public.inspiration_embeddings e
     where (e.status = 'pending' and e.next_attempt_at <= now())
        or (e.status = 'processing' and e.locked_at < now() - interval '10 minutes')
     order by e.next_attempt_at
     limit least(greatest(coalesce(p_limit, 5), 1), 20)
     for update skip locked
  ), upd as (
    update public.inspiration_embeddings e set status = 'processing', locked_at = now(), updated_at = now()
      from picked where e.media_id = picked.media_id
    returning e.media_id, e.attempts
  )
  select u.media_id, m.image_url, u.attempts from upd u join public.inspiration_media m on m.id = u.media_id;
$$;

-- Returns an already computed vector for identical image bytes (same model and weights) so the model is not run twice.
create or replace function public.embedding_by_hash(p_sha text, p_model text, p_pretrained text)
returns extensions.vector language sql stable security definer set search_path = public, extensions as $$
  select embedding from public.inspiration_embeddings
   where image_sha256 = p_sha and model = p_model and pretrained = p_pretrained and status = 'ready' limit 1;
$$;

-- Only stores the vector if the image has not changed since the job was claimed (p_image_url must still match).
create or replace function public.complete_embedding_job(p_media uuid, p_image_url text, p_model text, p_pretrained text, p_dim integer, p_sha text, p_embedding extensions.vector)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare n integer;
begin
  if p_dim <> 512 or extensions.vector_dims(p_embedding) <> 512 then raise exception 'unexpected embedding dimension'; end if;
  update public.inspiration_embeddings e
     set embedding = p_embedding, model = p_model, pretrained = p_pretrained, dim = p_dim, image_sha256 = p_sha,
         status = 'ready', last_error = null, locked_at = null, updated_at = now()
    from public.inspiration_media m
   where e.media_id = p_media and m.id = e.media_id and m.image_url = p_image_url;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Retry with exponential backoff; after 5 attempts the job is marked failed (visible, not retried).
create or replace function public.fail_embedding_job(p_media uuid, p_image_url text, p_error text)
returns text language plpgsql security definer set search_path = public as $$
declare r text;
begin
  update public.inspiration_embeddings e
     set attempts = e.attempts + 1,
         status = case when e.attempts + 1 >= 5 then 'failed' else 'pending' end,
         next_attempt_at = now() + (power(2, e.attempts + 1) || ' minutes')::interval,
         last_error = left(coalesce(p_error, 'unknown error'), 500), locked_at = null, updated_at = now()
    from public.inspiration_media m
   where e.media_id = p_media and m.id = e.media_id and m.image_url = p_image_url
  returning e.status into r;
  return r;
end $$;

revoke all on function public.claim_embedding_jobs(integer), public.embedding_by_hash(text,text,text),
  public.complete_embedding_job(uuid,text,text,text,integer,text,extensions.vector), public.fail_embedding_job(uuid,text,text) from public, anon, authenticated;
grant execute on function public.claim_embedding_jobs(integer), public.embedding_by_hash(text,text,text),
  public.complete_embedding_job(uuid,text,text,text,integer,text,extensions.vector), public.fail_embedding_job(uuid,text,text) to service_role;

-- ---------------------------------------------------------------- search RPCs
-- SECURITY DEFINER only because clients cannot read the embeddings table; visibility is enforced inside:
-- published post, active published business. Filters apply before ranking. Same row shape as browse_inspiration plus similarity.
create or replace function public.search_inspiration_by_embedding(
  p_embedding extensions.vector, p_business uuid default null, p_staff uuid default null, p_category text default null,
  p_service uuid default null, p_exclude uuid default null, p_limit integer default 30,
  p_model text default 'ViT-B-32', p_pretrained text default 'laion2b_s34b_b79k')
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select m.id, m.image_url, m.media_type, coalesce(m.title, m.caption, s.name), m.caption, m.description, m.tags, m.published_at,
         b.id, b.slug, b.name, b.city_municipality, b.is_verified,
         pc.slug, pc.name, ppc.name, s.name,
         v.id, v.name, v.price_minor, v.duration_minutes,
         sm.display_name, 'business_portfolio'::text,
         (1 - (e.embedding <=> p_embedding))::double precision
    from public.inspiration_embeddings e
    join public.inspiration_media m on m.id = e.media_id and m.status = 'published'
    join public.businesses b on b.id = m.business_id and b.is_published and b.status = 'active'
    left join public.inspiration_categories pc on pc.id = m.platform_category_id
    left join public.inspiration_categories ppc on ppc.id = pc.parent_id
    left join public.inspiration_styles s on s.id = m.style_id
    left join public.services v on v.id = m.linked_service_id and v.is_active
    left join public.staff_members sm on sm.user_id = m.staff_user_id and sm.business_id = m.business_id
   where e.status = 'ready' and e.model = p_model and e.pretrained = p_pretrained
     and p_embedding is not null
     and (p_business is null or m.business_id = p_business)
     and (p_staff is null or m.staff_user_id = p_staff)
     and (p_service is null or m.linked_service_id = p_service)
     and (p_exclude is null or m.id <> p_exclude)
     and (p_category is null or pc.slug = p_category or ppc.slug = p_category)
   order by e.embedding <=> p_embedding
   limit least(greatest(coalesce(p_limit, 30), 1), 60);
$$;

-- "More like this": ranks other published posts against a published post's own stored vector.
create or replace function public.similar_inspiration(p_post uuid, p_limit integer default 12)
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select r.* from public.inspiration_embeddings src
    join public.inspiration_media sm_ on sm_.id = src.media_id and sm_.status = 'published'
    join public.businesses sb on sb.id = sm_.business_id and sb.is_published and sb.status = 'active'
    cross join lateral public.search_inspiration_by_embedding(src.embedding, null, null, null, null, p_post, p_limit, src.model, src.pretrained) r
   where src.media_id = p_post and src.status = 'ready';
$$;

revoke all on function public.search_inspiration_by_embedding(extensions.vector,uuid,uuid,text,uuid,uuid,integer,text,text), public.similar_inspiration(uuid,integer) from public;
grant execute on function public.search_inspiration_by_embedding(extensions.vector,uuid,uuid,text,uuid,uuid,integer,text,text), public.similar_inspiration(uuid,integer) to anon, authenticated, service_role;


-- ============================================================
-- 20261128000007_look_near_me.sql
-- ============================================================

-- Phase 7: "Find this look near me". Same visibility rules and result shape as search_inspiration_by_embedding, plus a radius filter.
-- Privacy: the customer's position is rounded to 2 decimals (about 1 km) here as well and is never stored (the function is STABLE).
-- Only the business's PUBLIC pin is used (exact or approximate); hidden / after_booking businesses are excluded and no business
-- coordinates are returned. The distance is coarse: rounded UP to a whole kilometre.

create or replace function public.search_inspiration_near(
  p_embedding extensions.vector, p_lat double precision, p_lng double precision, p_radius_km double precision default 10,
  p_category text default null, p_service uuid default null, p_exclude uuid default null, p_limit integer default 30,
  p_model text default 'ViT-B-32', p_pretrained text default 'laion2b_s34b_b79k')
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text, similarity double precision, distance_km double precision)
language sql stable security definer set search_path = public, extensions as $$
  with q as (
    select round(p_lat::numeric, 2)::double precision as lat, round(p_lng::numeric, 2)::double precision as lng,
           least(greatest(coalesce(p_radius_km, 10), 1), 50) as rad
     where p_embedding is not null and p_lat between -90 and 90 and p_lng between -180 and 180
  )
  select m.id, m.image_url, m.media_type, coalesce(m.title, m.caption, s.name), m.caption, m.description, m.tags, m.published_at,
         b.id, b.slug, b.name, b.city_municipality, b.is_verified,
         pc.slug, pc.name, ppc.name, s.name,
         v.id, v.name, v.price_minor, v.duration_minutes,
         sm.display_name, 'business_portfolio'::text,
         (1 - (e.embedding <=> p_embedding))::double precision,
         ceil(d.km)::double precision
    from q
    join public.businesses b on b.is_published and b.status = 'active'
     and b.latitude between q.lat - q.rad / 111.32 - 0.01 and q.lat + q.rad / 111.32 + 0.01
     and b.longitude between q.lng - q.rad / (111.32 * greatest(cos(radians(q.lat)), 0.01)) - 0.01 and q.lng + q.rad / (111.32 * greatest(cos(radians(q.lat)), 0.01)) + 0.01
    cross join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin
    cross join lateral (select 2 * 6371 * asin(sqrt(least(1, power(sin(radians(pin.lat - q.lat) / 2), 2)
                         + cos(radians(q.lat)) * cos(radians(pin.lat)) * power(sin(radians(pin.lng - q.lng) / 2), 2)))) as km) d
    join public.inspiration_media m on m.business_id = b.id and m.status = 'published'
    join public.inspiration_embeddings e on e.media_id = m.id and e.status = 'ready' and e.model = p_model and e.pretrained = p_pretrained
    left join public.inspiration_categories pc on pc.id = m.platform_category_id
    left join public.inspiration_categories ppc on ppc.id = pc.parent_id
    left join public.inspiration_styles s on s.id = m.style_id
    left join public.services v on v.id = m.linked_service_id and v.is_active
    left join public.staff_members sm on sm.user_id = m.staff_user_id and sm.business_id = m.business_id
   where d.km <= q.rad
     and (p_service is null or m.linked_service_id = p_service)
     and (p_exclude is null or m.id <> p_exclude)
     and (p_category is null or pc.slug = p_category or ppc.slug = p_category)
   order by e.embedding <=> p_embedding
   limit least(greatest(coalesce(p_limit, 30), 1), 60);
$$;

revoke all on function public.search_inspiration_near(extensions.vector,double precision,double precision,double precision,text,uuid,uuid,integer,text,text) from public;
grant execute on function public.search_inspiration_near(extensions.vector,double precision,double precision,double precision,text,uuid,uuid,integer,text,text) to anon, authenticated, service_role;


-- ============================================================
-- 20261128000008_booking_references.sql
-- ============================================================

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


-- ============================================================
-- 20261128000009_analytics_moderation.sql
-- ============================================================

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


-- ============================================================
-- 20261128000010_ai_studio.sql
-- ============================================================

-- AI Studio Phase 1: Create My Look (nails first). See docs/AI_STUDIO_PLAN.md.
-- Design rules: customers can READ their own rows; every write that costs money or changes quota goes through service-role-only functions
-- called by the trusted server (src/app/api/studio/*). Files live in a PRIVATE bucket. Nothing here is ever public.

-- ───────── configuration (data, not code) ─────────
create table if not exists public.ai_studio_categories (
  slug text primary key, name text not null, is_active boolean not null default false, sort_order integer not null default 0
);
insert into public.ai_studio_categories (slug, name, is_active, sort_order) values
  ('nails', 'Nails', true, 1), ('hair', 'Hair', false, 2), ('lashes', 'Lashes', false, 3), ('tattoos', 'Tattoos', false, 4)
on conflict (slug) do nothing;

create table if not exists public.ai_studio_limits (
  tier text primary key, monthly_generations integer not null check (monthly_generations >= 0), daily_generations integer not null check (daily_generations >= 0)
);
insert into public.ai_studio_limits (tier, monthly_generations, daily_generations) values ('free', 5, 3) on conflict (tier) do nothing;

-- key/value switches. 'enabled' is the global kill switch; 'consent_version' is the disclosure version customers must have accepted.
create table if not exists public.ai_studio_settings (key text primary key, value jsonb not null);
insert into public.ai_studio_settings (key, value) values ('enabled', 'true'::jsonb), ('consent_version', '1'::jsonb) on conflict (key) do nothing;

alter table public.ai_studio_categories enable row level security;
alter table public.ai_studio_limits enable row level security;
alter table public.ai_studio_settings enable row level security;
revoke all on public.ai_studio_categories, public.ai_studio_limits, public.ai_studio_settings from anon, authenticated;
grant select on public.ai_studio_categories to authenticated;
create policy ai_studio_categories_read on public.ai_studio_categories for select to authenticated using (true);

-- ───────── consent to send content to the AI provider ─────────
create table if not exists public.ai_studio_consents (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version integer not null, accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.ai_studio_consents enable row level security;
revoke all on public.ai_studio_consents from anon, authenticated;
grant select on public.ai_studio_consents to authenticated;
create policy ai_studio_consents_own on public.ai_studio_consents for select to authenticated using (user_id = auth.uid());

-- ───────── sessions, generations, saved designs, usage ─────────
create table if not exists public.ai_studio_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null references public.ai_studio_categories(slug),
  mode text not null default 'create_look' check (mode in ('create_look')),   -- 'try_on' is added by a later phase
  title text, status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ai_studio_sessions_user_idx on public.ai_studio_sessions (user_id, updated_at desc);

create table if not exists public.ai_studio_generations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ai_studio_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_generation_id uuid references public.ai_studio_generations(id) on delete set null,
  generation_type text not null check (generation_type in ('create','refine')),
  category text not null references public.ai_studio_categories(slug),
  provider text not null, model text not null,
  title text,
  input_description text check (char_length(input_description) <= 1000),
  preferences jsonb not null default '{}'::jsonb,
  prompt text not null,
  reference_id uuid references public.customer_references(id) on delete set null,
  output_path text,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  error_code text, error_message text,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 80),
  duration_ms integer,
  created_at timestamptz not null default now(), started_at timestamptz, completed_at timestamptz,
  constraint ai_generation_done_has_output check (status <> 'completed' or output_path is not null)
);
create unique index if not exists ai_studio_generations_idem_uq on public.ai_studio_generations (user_id, idempotency_key);
create index if not exists ai_studio_generations_user_idx on public.ai_studio_generations (user_id, created_at desc);
create index if not exists ai_studio_generations_session_idx on public.ai_studio_generations (session_id, created_at);

create table if not exists public.ai_studio_saved_designs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  generation_id uuid not null references public.ai_studio_generations(id) on delete cascade,
  title text, created_at timestamptz not null default now(),
  unique (user_id, generation_id)
);

create table if not exists public.ai_studio_generation_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  generation_id uuid references public.ai_studio_generations(id) on delete set null,   -- usage history survives deleting the design
  provider text not null, model text not null,
  usage_units numeric not null default 1, estimated_cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_studio_usage_user_idx on public.ai_studio_generation_usage (user_id, created_at desc);

alter table public.ai_studio_sessions enable row level security;
alter table public.ai_studio_generations enable row level security;
alter table public.ai_studio_saved_designs enable row level security;
alter table public.ai_studio_generation_usage enable row level security;
revoke all on public.ai_studio_sessions, public.ai_studio_generations, public.ai_studio_saved_designs, public.ai_studio_generation_usage from anon, authenticated;
grant select on public.ai_studio_sessions, public.ai_studio_generations, public.ai_studio_generation_usage to authenticated;
grant select, insert, delete on public.ai_studio_saved_designs to authenticated;
create policy ai_studio_sessions_own on public.ai_studio_sessions for select to authenticated using (user_id = auth.uid());
create policy ai_studio_generations_own on public.ai_studio_generations for select to authenticated using (user_id = auth.uid());
create policy ai_studio_usage_own on public.ai_studio_generation_usage for select to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_read on public.ai_studio_saved_designs for select to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_delete on public.ai_studio_saved_designs for delete to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_insert on public.ai_studio_saved_designs for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.ai_studio_generations g where g.id = generation_id and g.user_id = auth.uid() and g.status = 'completed'));

-- ───────── private storage: written ONLY by the server (service role); the owner can read and delete their own folder ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-studio', 'ai-studio', false, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy ai_studio_files_read on storage.objects for select to authenticated
  using (bucket_id = 'ai-studio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy ai_studio_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ai-studio' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────── customer-facing functions ─────────
create or replace function public._studio_setting(p_key text) returns jsonb language sql stable security definer set search_path = public as $$
  select value from public.ai_studio_settings where key = p_key $$;
-- every customer is 'free' until a subscription tier exists; the limits themselves live in ai_studio_limits
create or replace function public._studio_tier(p_user uuid) returns text language sql stable as $$ select 'free'::text $$;

create or replace function public.studio_usage()
returns table (tier text, monthly_limit integer, monthly_used integer, daily_limit integer, daily_used integer, resets_at timestamptz, enabled boolean, consent_version integer, consented boolean)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); t text; l public.ai_studio_limits; v integer;
begin
  if uid is null then return; end if;
  t := public._studio_tier(uid); select * into l from public.ai_studio_limits where ai_studio_limits.tier = t;
  v := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
  return query select t, l.monthly_generations,
    (select count(*)::int from public.ai_studio_generations g where g.user_id = uid and g.created_at >= date_trunc('month', now())
       and (g.status = 'completed' or (g.status in ('pending','processing') and g.created_at > now() - interval '5 minutes'))),
    l.daily_generations,
    (select count(*)::int from public.ai_studio_generations g where g.user_id = uid and g.created_at >= date_trunc('day', now())
       and (g.status = 'completed' or (g.status in ('pending','processing') and g.created_at > now() - interval '5 minutes'))),
    date_trunc('month', now()) + interval '1 month',
    coalesce((public._studio_setting('enabled'))::text::boolean, false), v,
    exists (select 1 from public.ai_studio_consents c where c.user_id = uid and c.version >= v);
end $$;

create or replace function public.studio_accept_consent() returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v integer := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  insert into public.ai_studio_consents (user_id, version) values (uid, v) on conflict do nothing;
end $$;

-- Deleting returns the storage paths so the app can remove the files. Descendant designs keep their own images (parent link is just cleared).
create or replace function public.studio_delete_generation(p_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p text;
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  delete from public.ai_studio_generations where id = p_id and user_id = uid returning output_path into p;
  if not found then raise exception 'Design not found.'; end if;
  return case when p is null then '{}'::text[] else array[p] end;
end $$;
create or replace function public.studio_delete_session(p_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); paths text[];
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  if not exists (select 1 from public.ai_studio_sessions where id = p_id and user_id = uid) then raise exception 'Session not found.'; end if;
  select coalesce(array_agg(output_path) filter (where output_path is not null), '{}') into paths from public.ai_studio_generations where session_id = p_id and user_id = uid;
  delete from public.ai_studio_sessions where id = p_id and user_id = uid;
  return paths;
end $$;

-- ───────── server-only functions (service role). They take the user id explicitly because the server has already verified the token. ─────────
create or replace function public.studio_begin_generation(
  p_user uuid, p_session uuid, p_category text, p_type text, p_parent uuid, p_title text, p_description text, p_prefs jsonb, p_prompt text,
  p_reference uuid, p_key text, p_provider text, p_model text)
returns table (generation_id uuid, session_id uuid, status text, reused boolean, error_code text)
language plpgsql security definer set search_path = public as $$
declare g public.ai_studio_generations; s uuid; l public.ai_studio_limits; v integer; mth integer; dly integer; busy integer; par public.ai_studio_generations;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 7));          -- serialises one user's requests: quota can't be bypassed by parallel calls
  select * into g from public.ai_studio_generations x where x.user_id = p_user and x.idempotency_key = p_key;
  if found then return query select g.id, g.session_id, g.status, true, null::text; return; end if;

  if not coalesce((public._studio_setting('enabled'))::text::boolean, false) then return query select null::uuid, null::uuid, null::text, false, 'studio_disabled'; return; end if;
  if not exists (select 1 from public.ai_studio_categories c where c.slug = p_category and c.is_active) then return query select null::uuid, null::uuid, null::text, false, 'category_unavailable'; return; end if;
  if p_type not in ('create','refine') then return query select null::uuid, null::uuid, null::text, false, 'bad_request'; return; end if;

  v := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
  if not exists (select 1 from public.ai_studio_consents c where c.user_id = p_user and c.version >= v) then return query select null::uuid, null::uuid, null::text, false, 'consent_required'; return; end if;

  if p_reference is not null and not exists (select 1 from public.customer_references r where r.id = p_reference and r.user_id = p_user) then
    return query select null::uuid, null::uuid, null::text, false, 'reference_not_found'; return; end if;

  if p_type = 'refine' then
    select * into par from public.ai_studio_generations x where x.id = p_parent and x.user_id = p_user and x.status = 'completed' and x.output_path is not null;
    if not found then return query select null::uuid, null::uuid, null::text, false, 'parent_not_found'; return; end if;
    s := par.session_id;
  elsif p_session is not null then
    select id into s from public.ai_studio_sessions x where x.id = p_session and x.user_id = p_user and x.category = p_category;
    if s is null then return query select null::uuid, null::uuid, null::text, false, 'session_not_found'; return; end if;
  end if;

  select * into l from public.ai_studio_limits where tier = public._studio_tier(p_user);
  select count(*)::int into busy from public.ai_studio_generations x where x.user_id = p_user and x.status in ('pending','processing') and x.created_at > now() - interval '5 minutes';
  if busy >= 1 then return query select null::uuid, null::uuid, null::text, false, 'busy'; return; end if;
  select count(*)::int into mth from public.ai_studio_generations x where x.user_id = p_user and x.created_at >= date_trunc('month', now()) and x.status = 'completed';
  if mth >= l.monthly_generations then return query select null::uuid, null::uuid, null::text, false, 'limit_monthly'; return; end if;
  select count(*)::int into dly from public.ai_studio_generations x where x.user_id = p_user and x.created_at >= date_trunc('day', now()) and x.status = 'completed';
  if dly >= l.daily_generations then return query select null::uuid, null::uuid, null::text, false, 'limit_daily'; return; end if;

  if s is null then
    insert into public.ai_studio_sessions (user_id, category, title) values (p_user, p_category, left(coalesce(nullif(p_title, ''), nullif(p_description, ''), 'My look'), 80)) returning id into s;
  else
    update public.ai_studio_sessions set updated_at = now() where id = s;
  end if;
  insert into public.ai_studio_generations (session_id, user_id, parent_generation_id, generation_type, category, provider, model, title, input_description, preferences, prompt, reference_id, idempotency_key)
  values (s, p_user, case when p_type = 'refine' then p_parent end, p_type, p_category, p_provider, p_model, left(p_title, 80), left(p_description, 1000), coalesce(p_prefs, '{}'::jsonb), p_prompt, p_reference, p_key)
  returning * into g;
  return query select g.id, g.session_id, g.status, false, null::text;
end $$;

create or replace function public.studio_mark_processing(p_id uuid) returns void language sql security definer set search_path = public as $$
  update public.ai_studio_generations set status = 'processing', started_at = now() where id = p_id and status = 'pending' $$;

-- Usage is recorded ONLY when an image was really produced, so failed requests are never charged against the quota.
create or replace function public.studio_complete_generation(p_id uuid, p_path text, p_duration_ms integer, p_units numeric, p_cost numeric) returns boolean
language plpgsql security definer set search_path = public as $$
declare g public.ai_studio_generations;
begin
  update public.ai_studio_generations set status = 'completed', output_path = p_path, duration_ms = p_duration_ms, completed_at = now(), error_code = null, error_message = null
   where id = p_id and status in ('pending','processing') returning * into g;
  if not found then return false; end if;
  insert into public.ai_studio_generation_usage (user_id, generation_id, provider, model, usage_units, estimated_cost_usd) values (g.user_id, g.id, g.provider, g.model, p_units, p_cost);
  return true;
end $$;

create or replace function public.studio_fail_generation(p_id uuid, p_code text, p_message text) returns void language sql security definer set search_path = public as $$
  update public.ai_studio_generations set status = 'failed', error_code = left(p_code, 60), error_message = left(p_message, 300), completed_at = now()
   where id = p_id and status in ('pending','processing') $$;

-- ───────── Inspiration boards: a generated design is a third kind of board item ─────────
alter table public.inspiration_board_items add column if not exists generation_id uuid references public.ai_studio_generations(id) on delete cascade;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.inspiration_board_items'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%post_id%reference_id%' loop
    execute format('alter table public.inspiration_board_items drop constraint %I', c);
  end loop;
end $$;
alter table public.inspiration_board_items add constraint inspiration_board_items_one_source
  check ((post_id is not null)::int + (reference_id is not null)::int + (generation_id is not null)::int = 1);
create unique index if not exists inspiration_board_items_gen_uq on public.inspiration_board_items (board_id, generation_id) where generation_id is not null;

drop policy if exists inspiration_board_items_own on public.inspiration_board_items;
create policy inspiration_board_items_own on public.inspiration_board_items for all
  using (exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid()))
  with check (
    exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid())
    and (post_id is null or exists (select 1 from public.inspiration_media m where m.id = post_id and m.status = 'published' and public.is_published_business(m.business_id)))
    and (reference_id is null or exists (select 1 from public.customer_references r where r.id = reference_id and r.user_id = auth.uid()))
    and (generation_id is null or exists (select 1 from public.ai_studio_generations g where g.id = generation_id and g.user_id = auth.uid() and g.status = 'completed')));

drop function if exists public.get_board_items(uuid);
create or replace function public.get_board_items(p_board uuid)
returns table (item_id uuid, pos integer, post_id uuid, available boolean, image_url text, title text, business_name text, business_slug text,
               reference_id uuid, reference_path text, reference_title text, generation_id uuid, generation_path text, generation_title text)
language sql stable security invoker set search_path = public as $$
  select i.id, i.position, i.post_id, (i.reference_id is not null or i.generation_id is not null or p.id is not null),
         p.image_url, coalesce(p.title, p.caption), b.name, b.slug, i.reference_id, r.storage_path, r.title, i.generation_id, g.output_path, g.title
    from public.inspiration_board_items i
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
    left join public.customer_references r on r.id = i.reference_id
    left join public.ai_studio_generations g on g.id = i.generation_id
   where i.board_id = p_board
   order by i.position, i.created_at;
$$;
revoke execute on function public.get_board_items(uuid) from anon, public;
grant execute on function public.get_board_items(uuid) to authenticated;

-- ───────── Sharing a design with a business (explicit, attached to a live booking) ─────────
alter table public.booking_references add column if not exists generation_id uuid references public.ai_studio_generations(id) on delete cascade;
alter table public.booking_references add column if not exists generation_path text;     -- copied at share time so the business never needs to read the generations table
alter table public.booking_references add column if not exists generation_title text;
alter table public.booking_references drop constraint if exists booking_references_one_source;
alter table public.booking_references add constraint booking_references_one_source
  check ((post_id is not null)::int + (reference_id is not null)::int + (generation_id is not null)::int = 1);
create unique index if not exists booking_references_gen_uq on public.booking_references (appointment_id, generation_id) where generation_id is not null;

-- Only people who can already read that booking can read the image, and only while the reference exists.
create policy ai_studio_files_booking_read on storage.objects for select to authenticated
  using (bucket_id = 'ai-studio' and exists (select 1 from public.booking_references br where br.generation_path = storage.objects.name));

create or replace function public.attach_booking_design(p_appointment uuid, p_generation uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; g public.ai_studio_generations;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment', 'confirmed') then raise exception 'booking_not_active'; end if;
  select * into g from public.ai_studio_generations x where x.id = p_generation and x.user_id = uid and x.status = 'completed' and x.output_path is not null;
  if not found then raise exception 'Design not found.'; end if;
  insert into public.booking_references (appointment_id, user_id, generation_id, generation_path, generation_title)
  values (a.id, uid, g.id, g.output_path, coalesce(g.title, 'AI-generated design')) on conflict do nothing;
  return (select count(*)::int from public.booking_references where appointment_id = a.id);
end $$;

drop function if exists public.get_booking_references(uuid);
create or replace function public.get_booking_references(p_appointment uuid)
returns table (id uuid, post_id uuid, reference_id uuid, image_url text, title text, business_name text, business_slug text,
               post_available boolean, reference_path text, reference_title text, created_at timestamptz,
               generation_id uuid, generation_path text, generation_title text)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_team boolean;
begin
  if uid is null then return; end if;
  select * into a from public.appointments x where x.id = p_appointment;
  if not found then return; end if;
  v_team := coalesce(public.has_perm(a.business_id, 'view_all_appointments'), false) or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false);
  if a.customer_user_id <> uid and not v_team then return; end if;
  return query
    select br.id, br.post_id, br.reference_id,
           case when ok.visible then m.image_url end, case when ok.visible then coalesce(m.title, m.caption) end,
           case when ok.visible then b.name end, case when ok.visible then b.slug::text end,
           (br.post_id is null) or ok.visible,
           r.storage_path, r.title, br.created_at, br.generation_id, br.generation_path, br.generation_title
      from public.booking_references br
      left join public.inspiration_media m on m.id = br.post_id
      left join public.businesses b on b.id = m.business_id
      left join public.customer_references r on r.id = br.reference_id
      cross join lateral (select (m.status = 'published' and b.is_published and b.status = 'active') or (v_team and m.business_id = a.business_id) as visible) ok
     where br.appointment_id = a.id
     order by br.created_at;
end $$;

-- ───────── grants ─────────
revoke all on function public._studio_setting(text), public._studio_tier(uuid) from public, anon, authenticated;
revoke all on function public.studio_usage(), public.studio_accept_consent(), public.studio_delete_generation(uuid), public.studio_delete_session(uuid),
  public.attach_booking_design(uuid, uuid), public.get_booking_references(uuid) from public, anon;
grant execute on function public.studio_usage(), public.studio_accept_consent(), public.studio_delete_generation(uuid), public.studio_delete_session(uuid),
  public.attach_booking_design(uuid, uuid), public.get_booking_references(uuid) to authenticated;
revoke all on function public.studio_begin_generation(uuid, uuid, text, text, uuid, text, text, jsonb, text, uuid, text, text, text),
  public.studio_mark_processing(uuid), public.studio_complete_generation(uuid, text, integer, numeric, numeric), public.studio_fail_generation(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.studio_begin_generation(uuid, uuid, text, text, uuid, text, text, jsonb, text, uuid, text, text, text),
  public.studio_mark_processing(uuid), public.studio_complete_generation(uuid, text, integer, numeric, numeric), public.studio_fail_generation(uuid, text, text) to service_role;


-- ============================================================
-- 20261128000011_ai_studio_inputs.sql
-- ============================================================

-- AI Studio: server-only helper that returns the private storage paths a generation needs (the customer's reference photo and the parent design for a refinement).
-- Never callable by customers or anonymous users.
create or replace function public.studio_load_inputs(p_id uuid)
returns table (user_id uuid, reference_path text, parent_path text)
language sql stable security definer set search_path = public as $$
  select g.user_id, r.storage_path, p.output_path
    from public.ai_studio_generations g
    left join public.customer_references r on r.id = g.reference_id and r.user_id = g.user_id
    left join public.ai_studio_generations p on p.id = g.parent_generation_id and p.user_id = g.user_id and p.status = 'completed'
   where g.id = p_id
$$;
revoke all on function public.studio_load_inputs(uuid) from public, anon, authenticated;
grant execute on function public.studio_load_inputs(uuid) to service_role;


-- ============================================================
-- 20261128000012_appointment_preferences.sql
-- ============================================================

-- Pre-Appointment Preferences. Additive only. Reference images reuse booking_references (private, shared with the business only while attached).
-- All writes go through the RPCs below; nobody writes these tables directly.

insert into public.business_categories (slug, name, sort_order) values
  ('tattoos','Tattoos',7), ('massage','Massage',8), ('pet-grooming','Pet grooming',9), ('auto-detailing','Auto detailing',10)
on conflict (slug) do nothing;

-- ───────────────────────── tables ─────────────────────────
create table if not exists public.appointment_preferences (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_user_id uuid not null,
  service_id uuid,
  category text not null default 'other',
  styles text[] not null default '{}' check (coalesce(array_length(styles, 1), 0) <= 6),
  options jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object' and length(options::text) <= 4000),
  expectation text check (expectation is null or expectation in ('close_to_reference', 'open_to_recommendations', 'decide_on_arrival')),
  notes text check (notes is null or length(notes) <= 1000),
  reviewed_at timestamptz,
  reviewed_by uuid,
  last_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointment_preferences_business_idx on public.appointment_preferences (business_id, created_at desc);

-- What a business offers customers to pick from. No row = category defaults. Enabled/choices only narrow what customers see.
create table if not exists public.business_preference_options (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category text not null,
  field_key text not null check (length(field_key) between 1 and 40),
  enabled boolean not null default true,
  choices text[] not null default '{}' check (coalesce(array_length(choices, 1), 0) <= 24),
  updated_at timestamptz not null default now(),
  unique (business_id, category, field_key)
);

alter table public.appointment_preferences enable row level security;
alter table public.business_preference_options enable row level security;

create or replace function public._can_see_appointment(a public.appointments) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    a.customer_user_id = auth.uid()
    or coalesce(public.has_perm(a.business_id, 'view_all_appointments'), false)
    or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false));
$$;

drop policy if exists appointment_preferences_read on public.appointment_preferences;
create policy appointment_preferences_read on public.appointment_preferences for select using (
  customer_user_id = auth.uid()
  or public.has_perm(business_id, 'view_all_appointments')
  or exists (select 1 from public.appointments a where a.id = appointment_id and a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id)));

drop policy if exists preference_options_read on public.business_preference_options;
create policy preference_options_read on public.business_preference_options for select to authenticated using (true);

revoke insert, update, delete on public.appointment_preferences, public.business_preference_options from anon, authenticated;

-- ───────────────────────── RPCs ─────────────────────────
create or replace function public.save_appointment_preferences(p_appointment uuid, p_styles text[], p_options jsonb, p_expectation text, p_notes text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_cat text; k text; v jsonb; x text; cfg public.business_preference_options;
        existing public.appointment_preferences; v_imgs int; v_new boolean; v_notify boolean; v_title text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id is distinct from uid then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment', 'confirmed') or a.starts_at <= now() then raise exception 'Preferences can only be changed before the appointment starts.'; end if;
  p_options := coalesce(p_options, '{}'::jsonb);
  if jsonb_typeof(p_options) <> 'object' or length(p_options::text) > 4000 then raise exception 'Invalid preferences.'; end if;
  if coalesce(array_length(p_styles, 1), 0) > 6 then raise exception 'Choose up to 6 styles.'; end if;
  p_notes := nullif(btrim(coalesce(p_notes, '')), '');
  if p_notes is not null and length(p_notes) > 1000 then raise exception 'Notes can be up to 1000 characters.'; end if;
  if p_expectation is not null and p_expectation not in ('close_to_reference', 'open_to_recommendations', 'decide_on_arrival') then raise exception 'Invalid expectation.'; end if;

  select coalesce(c.slug, 'other') into v_cat from public.services s left join public.business_categories c on c.id = s.category_id where s.id = a.service_id;
  v_cat := coalesce(v_cat, 'other');

  -- Respect what this business offers: disabled fields are refused, and where the business lists choices only those are accepted.
  for k, v in select * from jsonb_each(p_options) loop
    select * into cfg from public.business_preference_options where business_id = a.business_id and category = v_cat and field_key = k;
    if found and not cfg.enabled then raise exception 'This business doesn''t use the option "%".', k; end if;
    if found and coalesce(array_length(cfg.choices, 1), 0) > 0 then
      for x in select jsonb_array_elements_text(case when jsonb_typeof(v) = 'array' then v else jsonb_build_array(v #>> '{}') end) loop
        if x is not null and not (x = any(cfg.choices)) then raise exception 'That choice isn''t offered for "%".', k; end if;
      end loop;
    end if;
  end loop;

  select * into existing from public.appointment_preferences where appointment_id = a.id;
  v_new := not found;
  select count(*) into v_imgs from public.booking_references where appointment_id = a.id;

  insert into public.appointment_preferences (appointment_id, business_id, customer_user_id, service_id, category, styles, options, expectation, notes)
  values (a.id, a.business_id, uid, a.service_id, v_cat, coalesce(p_styles, '{}'), p_options, p_expectation, p_notes)
  on conflict (appointment_id) do update set styles = excluded.styles, options = excluded.options, expectation = excluded.expectation, notes = excluded.notes,
    category = excluded.category, service_id = excluded.service_id, reviewed_at = null, reviewed_by = null, updated_at = now();

  -- Tell the team once on creation, and at most every 30 minutes for edits (no spam).
  v_notify := v_new or existing.last_notified_at is null or existing.last_notified_at < now() - interval '30 minutes';
  if v_notify then
    v_title := case when v_new then 'New appointment preferences' else 'Appointment preferences updated' end;
    perform public._notify_team(a.business_id, a.staff_id, 'preferences', v_title,
      case when v_imgs > 0 then format('A customer shared their preferences and %s reference image%s.', v_imgs, case when v_imgs = 1 then '' else 's' end) else 'A customer shared their preferences before their appointment.' end,
      a.id, uid);
    update public.appointment_preferences set last_notified_at = now() where appointment_id = a.id;
  end if;
  return jsonb_build_object('ok', true, 'created', v_new);
end $$;

create or replace function public.get_appointment_preferences(p_appointment uuid)
returns table (appointment_id uuid, category text, styles text[], options jsonb, expectation text, notes text, reviewed_at timestamptz, reviewed_by_name text, updated_at timestamptz, image_count int)
language plpgsql stable security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments x where x.id = p_appointment;
  if not found or not public._can_see_appointment(a) then return; end if;
  return query select p.appointment_id, p.category, p.styles, p.options, p.expectation, p.notes, p.reviewed_at,
      (select pr.full_name from public.profiles pr where pr.id = p.reviewed_by), p.updated_at,
      (select count(*)::int from public.booking_references br where br.appointment_id = p.appointment_id)
    from public.appointment_preferences p where p.appointment_id = a.id;
end $$;

create or replace function public.mark_preferences_reviewed(p_appointment uuid, p_reviewed boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'forbidden'; end if;
  -- the customer can see their own booking but is never allowed to mark it reviewed
  if not (coalesce(public.has_perm(a.business_id, 'manage_appointments'), false)
          or (coalesce(public.has_perm(a.business_id, 'mark_appointments'), false) and public._can_see_appointment(a))
          or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false)) then raise exception 'forbidden'; end if;
  update public.appointment_preferences set reviewed_at = case when p_reviewed then now() end, reviewed_by = case when p_reviewed then auth.uid() end
   where appointment_id = a.id;
end $$;

create or replace function public.set_preference_option(p_business uuid, p_category text, p_field text, p_enabled boolean, p_choices text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.has_perm(p_business, 'manage_services'), false) then raise exception 'forbidden'; end if;
  insert into public.business_preference_options (business_id, category, field_key, enabled, choices)
  values (p_business, p_category, p_field, coalesce(p_enabled, true), coalesce(p_choices, '{}'))
  on conflict (business_id, category, field_key) do update set enabled = excluded.enabled, choices = excluded.choices, updated_at = now();
end $$;

revoke all on function public.save_appointment_preferences(uuid, text[], jsonb, text, text), public.get_appointment_preferences(uuid),
  public.mark_preferences_reviewed(uuid, boolean), public.set_preference_option(uuid, text, text, boolean, text[]), public._can_see_appointment(public.appointments) from public, anon;
grant execute on function public.save_appointment_preferences(uuid, text[], jsonb, text, text), public.get_appointment_preferences(uuid),
  public.mark_preferences_reviewed(uuid, boolean), public.set_preference_option(uuid, text, text, boolean, text[]) to authenticated;


-- ============================================================
-- 20261129000001_match_professionals.sql
-- ============================================================

-- Portfolio-based professional matching (Phase 1 of personalization). No new tables.
-- Ranks PUBLISHED businesses for a look using only real data:
--   a post (category, style, tags, and visual similarity when the post has an embedding) or a plain category + keywords (for AI Studio designs).
-- Services without a category count when the business is itself listed in the matching category (older services were never categorised).
-- A business qualifies only if it is published/active, takes instant bookings right now, and has an ACTIVE service in the matching business category.
-- Reasons are honest labels; 'similar_look' appears only when the stored embeddings actually ranked that business.
-- SECURITY DEFINER only to read embeddings through similar_inspiration; visibility is enforced inside.

create or replace function public._business_category_for(p_top text) returns text language sql immutable as $$
  select case
    when p_top is null then null
    when p_top in ('nails','lashes','hair','tattoos') then p_top
    when p_top in ('brows','beauty-and-skin') then 'esthetics'
    else p_top end;
$$;

create or replace function public.match_professionals(
  p_post uuid default null, p_category text default null, p_terms text[] default '{}',
  p_lat double precision default null, p_lng double precision default null, p_radius_km double precision default null,
  p_limit integer default 8, p_offset integer default 0)
returns table (business_id uuid, slug text, name text, city text, is_verified boolean, cover_image_url text,
               avg_rating numeric, review_count bigint, distance_km double precision, reasons text[], score integer,
               portfolio jsonb, services jsonb, price_from_minor integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_top text; v_tags text[] := '{}'; v_style text; v_src_biz uuid; v_biz_cat text; v_cat_id uuid;
  v_terms text[] := coalesce((select array_agg(lower(btrim(t))) from unnest(coalesce(p_terms, '{}')) t where btrim(t) <> ''), '{}');
  v_lim int := least(greatest(coalesce(p_limit, 8), 1), 24); v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if p_post is not null then
    select coalesce(ppc.slug, pc.slug), coalesce(m.tags, '{}'), lower(s.name), m.business_id
      into v_top, v_tags, v_style, v_src_biz
      from public.inspiration_media m
      join public.businesses b on b.id = m.business_id and b.is_published and b.status = 'active'
      left join public.inspiration_categories pc on pc.id = m.platform_category_id
      left join public.inspiration_categories ppc on ppc.id = pc.parent_id
      left join public.inspiration_styles s on s.id = m.style_id
     where m.id = p_post and m.status = 'published';
    if not found then return; end if;
  else
    v_top := lower(nullif(btrim(p_category), ''));
  end if;
  v_biz_cat := public._business_category_for(v_top);
  select id into v_cat_id from public.business_categories where slug = v_biz_cat;
  -- A look in a category we cannot map to a business category cannot be matched to "real services": return nothing rather than guess.
  if v_biz_cat is null or v_cat_id is null then return; end if;
  v_tags := (select coalesce(array_agg(lower(t)), '{}') from unnest(v_tags) t) || v_terms;

  return query
  with visual as (
    select r.business_id as bid, max(r.similarity) as sim
      from public.similar_inspiration(p_post, 60) r where p_post is not null group by r.business_id
  ), cands as (
    select b.id, b.slug::text as slug, b.name, b.city_municipality, b.is_verified, b.cover_image_url, pin.lat as plat, pin.lng as plng
      from public.businesses b
      left join lateral public._public_pin(b.latitude, b.longitude, b.location_visibility, b.id) pin on true
      left join public.booking_settings bs on bs.business_id = b.id
     where b.is_published and b.status = 'active'
       and coalesce(not bs.bookings_paused, true) and coalesce(bs.instant_booking_enabled, true)
       and exists (select 1 from public.services sv where sv.business_id = b.id and sv.is_active and (sv.category_id = v_cat_id or (sv.category_id is null and exists (select 1 from public.business_category_links l where l.business_id = sv.business_id and l.category_id = v_cat_id))))
  ), posts as (
    -- this business's published work in the same top-level category, flagged when it shares a tag, the style, or a keyword
    select m.business_id as bid, m.id as pid, m.image_url, coalesce(m.title, m.caption, s.name) as title, m.published_at,
           (v_style is not null and lower(s.name) = v_style
              or exists (select 1 from unnest(m.tags) t where lower(t) = any (v_tags))
              or exists (select 1 from unnest(v_terms) k where lower(coalesce(m.title, '') || ' ' || coalesce(s.name, '')) like '%' || k || '%')) as styled
      from public.inspiration_media m
      join cands c on c.id = m.business_id
      left join public.inspiration_categories pc on pc.id = m.platform_category_id
      left join public.inspiration_categories ppc on ppc.id = pc.parent_id
      left join public.inspiration_styles s on s.id = m.style_id
     where m.status = 'published' and coalesce(ppc.slug, pc.slug) = v_top and m.id is distinct from p_post
  ), per as (
    select c.*,
           (select count(*) from posts p where p.bid = c.id) as n_posts,
           (select count(*) from posts p where p.bid = c.id and p.styled) as n_styled,
           (select sim from visual v where v.bid = c.id) as sim,
           coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = c.id), 0) as rating,
           (select count(*) from public.reviews r where r.business_id = c.id) as n_reviews,
           case when p_lat is not null and c.plat is not null then
             2 * 6371 * asin(sqrt(least(1, power(sin(radians(c.plat - p_lat) / 2), 2) + cos(radians(p_lat)) * cos(radians(c.plat)) * power(sin(radians(c.plng - p_lng) / 2), 2)))) end as dist
      from cands c
  ), scored as (
    select per.*,
           (case when sim is not null then 40 + round(sim * 20)::int else 0 end) + least(n_styled, 3) * 8 + least(n_posts, 5) * 2
           + case when n_reviews > 0 then round(rating)::int * 2 else 0 end
           + case when dist is not null then greatest(0, 10 - round(dist)::int) else 0 end as pts
      from per
     where p_radius_km is null or p_lat is null or (dist is not null and dist <= p_radius_km)
  )
  select s.id, s.slug, s.name, s.city_municipality, s.is_verified, s.cover_image_url,
         s.rating, s.n_reviews, case when s.dist is null then null else ceil(s.dist) end,
         array_remove(array[
           case when s.sim is not null then 'similar_look' end,
           case when s.n_styled > 0 then 'similar_style' end,
           'matching_category',
           case when s.n_posts > 0 then 'relevant_portfolio' end,
           'offers_service'], null),
         s.pts::int,
         coalesce((select jsonb_agg(jsonb_build_object('id', q.pid, 'image_url', q.image_url, 'title', q.title))
                     from (select * from posts p where p.bid = s.id order by p.styled desc, p.published_at desc nulls last limit 3) q), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'price_minor', q.price_minor, 'duration_minutes', q.duration_minutes))
                     from (select sv.id, sv.name, sv.price_minor, sv.duration_minutes from public.services sv
                            where sv.business_id = s.id and sv.is_active and (sv.category_id = v_cat_id or (sv.category_id is null and exists (select 1 from public.business_category_links l where l.business_id = sv.business_id and l.category_id = v_cat_id))) order by sv.price_minor limit 3) q), '[]'::jsonb),
         (select min(sv.price_minor) from public.services sv where sv.business_id = s.id and sv.is_active and (sv.category_id = v_cat_id or (sv.category_id is null and exists (select 1 from public.business_category_links l where l.business_id = sv.business_id and l.category_id = v_cat_id))))::int
    from scored s
   order by s.pts desc, s.rating desc, s.name
   limit v_lim offset v_off;
end $$;

revoke all on function public.match_professionals(uuid,text,text[],double precision,double precision,double precision,integer,integer) from public;
grant execute on function public.match_professionals(uuid,text,text[],double precision,double precision,double precision,integer,integer) to anon, authenticated;


-- ============================================================
-- 20261129000002_my_style.sql
-- ============================================================

-- My Style (Phase 3): one private row per customer. Nothing else in the app writes to it and no business, staff or admin role can read it.
-- Saved inspiration, AI designs, favourites and appointment history stay in their own tables; My Style only holds what the customer typed in.
create table if not exists public.customer_style_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  categories text[] not null default '{}' check (cardinality(categories) <= 9),
  colors text[] not null default '{}' check (cardinality(colors) <= 12),
  styles text[] not null default '{}' check (cardinality(styles) <= 20),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object' and length(attributes::text) <= 4000),
  use_for_personalization boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger customer_style_profiles_updated before update on public.customer_style_profiles for each row execute function public.set_updated_at();

alter table public.customer_style_profiles enable row level security;
drop policy if exists style_profile_owner_read on public.customer_style_profiles;
create policy style_profile_owner_read on public.customer_style_profiles for select to authenticated using (user_id = auth.uid());
-- Writes only through the functions below (they validate). No direct insert/update/delete from clients.
revoke all on public.customer_style_profiles from anon, authenticated;
grant select on public.customer_style_profiles to authenticated;

create or replace function public._style_list_ok(p_list text[], p_max int, p_len int) returns boolean language sql immutable as $$
  select p_list is not null and cardinality(p_list) <= p_max
     and not exists (select 1 from unnest(p_list) v where v is null or length(btrim(v)) = 0 or length(v) > p_len);
$$;

create or replace function public.get_my_style() returns setof public.customer_style_profiles
language sql stable security invoker set search_path = public as $$
  select * from public.customer_style_profiles where user_id = auth.uid();
$$;

create or replace function public.save_my_style(p_categories text[], p_colors text[], p_styles text[], p_attributes jsonb, p_use boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  known text[] := array['nails','hair','lashes','tattoos','barbers','esthetics','massage','pet-grooming','auto-detailing'];
  k text; v jsonb; e jsonb;
begin
  if uid is null then raise exception 'Sign in to save your style.'; end if;
  p_categories := coalesce(p_categories, '{}'); p_colors := coalesce(p_colors, '{}'); p_styles := coalesce(p_styles, '{}'); p_attributes := coalesce(p_attributes, '{}'::jsonb);
  if not public._style_list_ok(p_categories, 9, 30) or exists (select 1 from unnest(p_categories) c where not (c = any (known))) then raise exception 'Choose valid categories.'; end if;
  if not public._style_list_ok(p_colors, 12, 40) then raise exception 'Too many colors, or one is too long.'; end if;
  if not public._style_list_ok(p_styles, 20, 40) then raise exception 'Too many styles, or one is too long.'; end if;
  if jsonb_typeof(p_attributes) <> 'object' or length(p_attributes::text) > 4000 then raise exception 'Those details are too long.'; end if;
  for k, v in select * from jsonb_each(p_attributes) loop
    if not (k = any (p_categories)) or jsonb_typeof(v) <> 'object' then raise exception 'Details must belong to a chosen category.'; end if;
    for e in select value from jsonb_each(v) loop
      if jsonb_typeof(e) = 'string' then if length(e #>> '{}') > 40 then raise exception 'A detail is too long.'; end if;
      elsif jsonb_typeof(e) = 'array' then
        if jsonb_array_length(e) > 12 or exists (select 1 from jsonb_array_elements(e) x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 40) then raise exception 'A detail is too long.'; end if;
      else raise exception 'Invalid detail.'; end if;
    end loop;
  end loop;
  insert into public.customer_style_profiles (user_id, categories, colors, styles, attributes, use_for_personalization)
    values (uid, p_categories, p_colors, p_styles, p_attributes, coalesce(p_use, true))
  on conflict (user_id) do update set categories = excluded.categories, colors = excluded.colors, styles = excluded.styles,
    attributes = excluded.attributes, use_for_personalization = excluded.use_for_personalization;
end $$;

-- Deletes everything the customer saved in My Style. Their boards, designs, favourites and bookings are untouched.
create or replace function public.clear_my_style() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from public.customer_style_profiles where user_id = auth.uid();
end $$;

revoke all on function public._style_list_ok(text[],int,int), public.get_my_style(), public.save_my_style(text[],text[],text[],jsonb,boolean), public.clear_my_style() from public, anon;
grant execute on function public.get_my_style(), public.save_my_style(text[],text[],text[],jsonb,boolean), public.clear_my_style() to authenticated;


-- ============================================================
-- 20261129000003_barbers_inspiration_category.sql
-- ============================================================

-- Barbers as a platform inspiration category, so the Explore tab can offer it and businesses can publish work under it.
-- Idempotent seed data only: no schema change, no policy change. (Esthetics already exists as "Beauty and Skin"; the app labels it Esthetics.)
insert into public.inspiration_categories (business_id, name, slug, sort_order)
values (null, 'Barbers', 'barbers', 7)
on conflict (slug) where business_id is null do nothing;


-- ============================================================
-- 20261129000004_verified_reviews.sql
-- ============================================================

-- Verified reviews (Phase 4). A review can only be written by the customer of a COMPLETED appointment, once per appointment.
-- Before this, the reviews_insert policy let any signed-in user review any published business, so ratings could be unverified.
-- Direct inserts are removed; submit_review is the only way in. Editing or deleting your own review is unchanged.
drop policy if exists reviews_insert on public.reviews;
revoke insert on public.reviews from anon, authenticated;

create or replace function public.submit_review(p_appointment uuid, p_rating integer, p_body text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_id uuid; v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if uid is null then raise exception 'Sign in to leave a review.'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
  if v_body is not null and length(v_body) > 1000 then raise exception 'Keep your review under 1000 characters.'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'You can only review your own appointments.'; end if;
  if a.status <> 'completed' then raise exception 'You can review an appointment once it is completed.'; end if;
  if public.is_business_member(a.business_id) then raise exception 'You can''t review your own business.'; end if;
  if exists (select 1 from public.reviews r where r.appointment_id = a.id) then raise exception 'You have already reviewed this appointment.'; end if;
  insert into public.reviews (business_id, user_id, appointment_id, rating, body) values (a.business_id, uid, a.id, p_rating, v_body) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_review(uuid,integer,text) from public, anon;
grant execute on function public.submit_review(uuid,integer,text) to authenticated;
