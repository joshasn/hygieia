-- Barbers as a platform inspiration category, so the Explore tab can offer it and businesses can publish work under it.
-- Idempotent seed data only: no schema change, no policy change. (Esthetics already exists as "Beauty and Skin"; the app labels it Esthetics.)
insert into public.inspiration_categories (business_id, name, slug, sort_order)
values (null, 'Barbers', 'barbers', 7)
on conflict (slug) where business_id is null do nothing;
