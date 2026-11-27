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
