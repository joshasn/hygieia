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
