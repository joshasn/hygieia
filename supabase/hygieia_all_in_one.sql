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
