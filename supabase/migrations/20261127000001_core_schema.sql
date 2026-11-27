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
