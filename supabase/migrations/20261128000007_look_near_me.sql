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
