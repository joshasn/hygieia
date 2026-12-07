-- UNIFAI universal marketplace: category ("vertical") specific tools on top of the one business account.
-- Beauty keeps using services/appointments. Food gets menu items + pickup orders, Shopping gets products,
-- collections and stock + pickup orders, Services reuses `services` with quote-required pricing + quote requests.

alter table public.businesses
  add column if not exists vertical text not null default 'beauty' check (vertical in ('beauty','food','shopping','services'));

alter table public.services
  add column if not exists pricing_mode text not null default 'fixed' check (pricing_mode in ('fixed','quote'));  -- 'quote' → price_minor = 0, shown as "Quotation required"

-- ───────── Food & Drink: menu ─────────
create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  description text,
  price_minor integer not null check (price_minor >= 0),
  prep_minutes integer not null default 0 check (prep_minutes between 0 and 480),
  image_url text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists menu_items_business_idx on public.menu_items (business_id);
drop trigger if exists menu_items_updated on public.menu_items;
create trigger menu_items_updated before update on public.menu_items for each row execute function public.set_updated_at();

-- ───────── Shopping: collections + products ─────────
create table if not exists public.product_collections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0
);
create index if not exists product_collections_business_idx on public.product_collections (business_id);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  collection_id uuid references public.product_collections(id) on delete set null,
  name text not null,
  description text,
  price_minor integer not null check (price_minor >= 0),
  quantity integer not null default 0 check (quantity >= 0),
  pickup_available boolean not null default true,
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_business_idx on public.products (business_id);
drop trigger if exists products_updated on public.products;
create trigger products_updated before update on public.products for each row execute function public.set_updated_at();

-- ───────── Orders (Food and Shopping): pickup only for now ─────────
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'placed' check (status in ('placed','accepted','preparing','ready','completed','cancelled')),
  fulfilment text not null default 'pickup' check (fulfilment = 'pickup'),
  pickup_at timestamptz,
  note text,
  total_minor integer not null default 0 check (total_minor >= 0),   -- TODO: compute server-side from order_items before real payments
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_business_idx on public.orders (business_id, status);
create index if not exists orders_customer_idx on public.orders (customer_id);
drop trigger if exists orders_updated on public.orders;
create trigger orders_updated before update on public.orders for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  name text not null,                      -- snapshot at order time
  unit_price_minor integer not null check (unit_price_minor >= 0),
  quantity integer not null check (quantity > 0),
  check (num_nonnulls(menu_item_id, product_id) = 1)
);
create index if not exists order_items_order_idx on public.order_items (order_id);

-- ───────── Services: quote / appointment requests ─────────
create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  details text not null,
  preferred_date date,
  status text not null default 'new' check (status in ('new','quoted','accepted','declined','closed')),
  quoted_minor integer check (quoted_minor is null or quoted_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quote_requests_business_idx on public.quote_requests (business_id, status);
drop trigger if exists quote_requests_updated on public.quote_requests;
create trigger quote_requests_updated before update on public.quote_requests for each row execute function public.set_updated_at();

-- ───────── RLS: deny by default; public reads published catalogs; owners/managers manage; customers own their orders/requests ─────────
alter table public.menu_items          enable row level security;
alter table public.product_collections enable row level security;
alter table public.products            enable row level security;
alter table public.orders              enable row level security;
alter table public.order_items         enable row level security;
alter table public.quote_requests      enable row level security;

do $$ declare t text; begin
  foreach t in array array['menu_items','product_collections','products'] loop
    execute format('drop policy if exists %1$s_public_read on public.%1$s', t);
    execute format('create policy %1$s_public_read on public.%1$s for select using (public.is_published_business(business_id) or public.is_member_any_status(business_id))', t);
    execute format('drop policy if exists %1$s_manage on public.%1$s', t);
    execute format('create policy %1$s_manage on public.%1$s for all using (public.has_business_role(business_id, array[''owner'',''manager'']::public.business_role[])) with check (public.has_business_role(business_id, array[''owner'',''manager'']::public.business_role[]))', t);
  end loop;
end $$;

drop policy if exists orders_customer_read on public.orders;
create policy orders_customer_read on public.orders for select using (customer_id = auth.uid() or public.is_business_member(business_id));
drop policy if exists orders_customer_insert on public.orders;
create policy orders_customer_insert on public.orders for insert with check (customer_id = auth.uid() and status = 'placed' and public.is_published_business(business_id));
drop policy if exists orders_staff_update on public.orders;
create policy orders_staff_update on public.orders for update using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));

drop policy if exists order_items_read on public.order_items;
create policy order_items_read on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id));   -- inherits orders RLS
drop policy if exists order_items_customer_insert on public.order_items;
create policy order_items_customer_insert on public.order_items for insert with check (exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid() and o.status = 'placed'));

drop policy if exists quote_requests_read on public.quote_requests;
create policy quote_requests_read on public.quote_requests for select using (customer_id = auth.uid() or public.is_business_member(business_id));
drop policy if exists quote_requests_customer_insert on public.quote_requests;
create policy quote_requests_customer_insert on public.quote_requests for insert with check (customer_id = auth.uid() and status = 'new' and public.is_published_business(business_id));
drop policy if exists quote_requests_staff_update on public.quote_requests;
create policy quote_requests_staff_update on public.quote_requests for update using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
