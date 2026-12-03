-- OpenCLIP visual search: embeddings table (doubles as the job queue), automatic queueing, worker RPCs and search RPCs.
-- Business, staff, service and category are NOT copied here; they are joined from inspiration_media so they can never go stale.

create extension if not exists vector with schema extensions;

create table if not exists public.inspiration_embeddings (
  media_id        uuid primary key references public.inspiration_media(id) on delete cascade,
  model           text not null default 'ViT-B-32',
  pretrained      text not null default 'laion2b_s34b_b79k',
  dim             integer not null default 512,
  embedding       extensions.vector(512),
  image_sha256    text,
  status          text not null default 'pending' check (status in ('pending','processing','ready','failed')),
  attempts        integer not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  locked_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint inspiration_embeddings_ready_chk check (status <> 'ready' or embedding is not null)
);
create index if not exists inspiration_embeddings_queue_idx on public.inspiration_embeddings (next_attempt_at) where status in ('pending','processing');
create index if not exists inspiration_embeddings_sha_idx on public.inspiration_embeddings (image_sha256, model, pretrained) where status = 'ready';
create index if not exists inspiration_embeddings_hnsw on public.inspiration_embeddings using hnsw (embedding extensions.vector_cosine_ops) where status = 'ready';

-- Only the service role (the Python worker) touches this table directly. Clients go through the search RPCs.
alter table public.inspiration_embeddings enable row level security;
revoke all on public.inspiration_embeddings from anon, authenticated;

-- Queue a job whenever a post is created or its image changes. Uploads are never blocked: this only writes a small row.
create or replace function public._queue_embedding() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.media_type is distinct from 'image' or new.image_url is null then return new; end if;
  if tg_op = 'UPDATE' and new.image_url is not distinct from old.image_url then return new; end if;
  insert into public.inspiration_embeddings (media_id, status) values (new.id, 'pending')
  on conflict (media_id) do update
    set status = 'pending', embedding = null, image_sha256 = null, attempts = 0, last_error = null,
        next_attempt_at = now(), locked_at = null, updated_at = now();
  return new;
end $$;
drop trigger if exists inspiration_media_embed on public.inspiration_media;
create trigger inspiration_media_embed after insert or update of image_url on public.inspiration_media
  for each row execute function public._queue_embedding();

-- Backfill existing images.
insert into public.inspiration_embeddings (media_id)
select id from public.inspiration_media where media_type = 'image' and image_url is not null
on conflict (media_id) do nothing;

-- ---------------------------------------------------------------- worker RPCs (service role only)
create or replace function public.claim_embedding_jobs(p_limit integer default 5)
returns table (media_id uuid, image_url text, attempts integer)
language sql security definer set search_path = public as $$
  with picked as (
    select e.media_id from public.inspiration_embeddings e
     where (e.status = 'pending' and e.next_attempt_at <= now())
        or (e.status = 'processing' and e.locked_at < now() - interval '10 minutes')
     order by e.next_attempt_at
     limit least(greatest(coalesce(p_limit, 5), 1), 20)
     for update skip locked
  ), upd as (
    update public.inspiration_embeddings e set status = 'processing', locked_at = now(), updated_at = now()
      from picked where e.media_id = picked.media_id
    returning e.media_id, e.attempts
  )
  select u.media_id, m.image_url, u.attempts from upd u join public.inspiration_media m on m.id = u.media_id;
$$;

-- Returns an already computed vector for identical image bytes (same model and weights) so the model is not run twice.
create or replace function public.embedding_by_hash(p_sha text, p_model text, p_pretrained text)
returns extensions.vector language sql stable security definer set search_path = public, extensions as $$
  select embedding from public.inspiration_embeddings
   where image_sha256 = p_sha and model = p_model and pretrained = p_pretrained and status = 'ready' limit 1;
$$;

-- Only stores the vector if the image has not changed since the job was claimed (p_image_url must still match).
create or replace function public.complete_embedding_job(p_media uuid, p_image_url text, p_model text, p_pretrained text, p_dim integer, p_sha text, p_embedding extensions.vector)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare n integer;
begin
  if p_dim <> 512 or extensions.vector_dims(p_embedding) <> 512 then raise exception 'unexpected embedding dimension'; end if;
  update public.inspiration_embeddings e
     set embedding = p_embedding, model = p_model, pretrained = p_pretrained, dim = p_dim, image_sha256 = p_sha,
         status = 'ready', last_error = null, locked_at = null, updated_at = now()
    from public.inspiration_media m
   where e.media_id = p_media and m.id = e.media_id and m.image_url = p_image_url;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Retry with exponential backoff; after 5 attempts the job is marked failed (visible, not retried).
create or replace function public.fail_embedding_job(p_media uuid, p_image_url text, p_error text)
returns text language plpgsql security definer set search_path = public as $$
declare r text;
begin
  update public.inspiration_embeddings e
     set attempts = e.attempts + 1,
         status = case when e.attempts + 1 >= 5 then 'failed' else 'pending' end,
         next_attempt_at = now() + (power(2, e.attempts + 1) || ' minutes')::interval,
         last_error = left(coalesce(p_error, 'unknown error'), 500), locked_at = null, updated_at = now()
    from public.inspiration_media m
   where e.media_id = p_media and m.id = e.media_id and m.image_url = p_image_url
  returning e.status into r;
  return r;
end $$;

revoke all on function public.claim_embedding_jobs(integer), public.embedding_by_hash(text,text,text),
  public.complete_embedding_job(uuid,text,text,text,integer,text,extensions.vector), public.fail_embedding_job(uuid,text,text) from public, anon, authenticated;
grant execute on function public.claim_embedding_jobs(integer), public.embedding_by_hash(text,text,text),
  public.complete_embedding_job(uuid,text,text,text,integer,text,extensions.vector), public.fail_embedding_job(uuid,text,text) to service_role;

-- ---------------------------------------------------------------- search RPCs
-- SECURITY DEFINER only because clients cannot read the embeddings table; visibility is enforced inside:
-- published post, active published business. Filters apply before ranking. Same row shape as browse_inspiration plus similarity.
create or replace function public.search_inspiration_by_embedding(
  p_embedding extensions.vector, p_business uuid default null, p_staff uuid default null, p_category text default null,
  p_service uuid default null, p_exclude uuid default null, p_limit integer default 30,
  p_model text default 'ViT-B-32', p_pretrained text default 'laion2b_s34b_b79k')
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select m.id, m.image_url, m.media_type, coalesce(m.title, m.caption, s.name), m.caption, m.description, m.tags, m.published_at,
         b.id, b.slug, b.name, b.city_municipality, b.is_verified,
         pc.slug, pc.name, ppc.name, s.name,
         v.id, v.name, v.price_minor, v.duration_minutes,
         sm.display_name, 'business_portfolio'::text,
         (1 - (e.embedding <=> p_embedding))::double precision
    from public.inspiration_embeddings e
    join public.inspiration_media m on m.id = e.media_id and m.status = 'published'
    join public.businesses b on b.id = m.business_id and b.is_published and b.status = 'active'
    left join public.inspiration_categories pc on pc.id = m.platform_category_id
    left join public.inspiration_categories ppc on ppc.id = pc.parent_id
    left join public.inspiration_styles s on s.id = m.style_id
    left join public.services v on v.id = m.linked_service_id and v.is_active
    left join public.staff_members sm on sm.user_id = m.staff_user_id and sm.business_id = m.business_id
   where e.status = 'ready' and e.model = p_model and e.pretrained = p_pretrained
     and p_embedding is not null
     and (p_business is null or m.business_id = p_business)
     and (p_staff is null or m.staff_user_id = p_staff)
     and (p_service is null or m.linked_service_id = p_service)
     and (p_exclude is null or m.id <> p_exclude)
     and (p_category is null or pc.slug = p_category or ppc.slug = p_category)
   order by e.embedding <=> p_embedding
   limit least(greatest(coalesce(p_limit, 30), 1), 60);
$$;

-- "More like this": ranks other published posts against a published post's own stored vector.
create or replace function public.similar_inspiration(p_post uuid, p_limit integer default 12)
returns table (id uuid, image_url text, media_type text, title text, caption text, description text, tags text[], published_at timestamptz,
               business_id uuid, business_slug text, business_name text, business_city text, business_verified boolean,
               category_slug text, category_name text, parent_category_name text, style_name text,
               service_id uuid, service_name text, service_price_minor integer, service_duration_minutes integer,
               staff_name text, source text, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select r.* from public.inspiration_embeddings src
    join public.inspiration_media sm_ on sm_.id = src.media_id and sm_.status = 'published'
    join public.businesses sb on sb.id = sm_.business_id and sb.is_published and sb.status = 'active'
    cross join lateral public.search_inspiration_by_embedding(src.embedding, null, null, null, null, p_post, p_limit, src.model, src.pretrained) r
   where src.media_id = p_post and src.status = 'ready';
$$;

revoke all on function public.search_inspiration_by_embedding(extensions.vector,uuid,uuid,text,uuid,uuid,integer,text,text), public.similar_inspiration(uuid,integer) from public;
grant execute on function public.search_inspiration_by_embedding(extensions.vector,uuid,uuid,text,uuid,uuid,integer,text,text), public.similar_inspiration(uuid,integer) to anon, authenticated, service_role;
