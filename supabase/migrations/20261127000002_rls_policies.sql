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
