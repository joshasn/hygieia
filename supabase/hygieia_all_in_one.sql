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
