-- Expose businesses.vertical to discovery. `businesses` uses column-level grants for anon/authenticated, so the new column needs its own grant,
-- and the security_invoker view business_listings must append it (CREATE OR REPLACE VIEW can only add columns at the end).
grant select (vertical) on public.businesses to anon, authenticated;

create or replace view public.business_listings with (security_invoker = true) as
select
  b.id, b.slug, b.name, b.tagline, b.description, b.cover_image_url, b.logo_url,
  b.city_municipality, b.barangay, b.price_tier, b.is_verified,
  coalesce((select min(s.price_minor) from public.services s where s.business_id = b.id and s.is_active), 0) as min_price_minor,
  coalesce((select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id), 0) as avg_rating,
  (select count(*) from public.reviews r where r.business_id = b.id) as review_count,
  coalesce((select array_agg(c.slug) from public.business_category_links l
            join public.business_categories c on c.id = l.category_id where l.business_id = b.id), '{}') as category_slugs,
  b.vertical
from public.businesses b
where b.is_published;
grant select on public.business_listings to anon, authenticated;
