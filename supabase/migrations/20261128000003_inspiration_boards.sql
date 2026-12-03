-- Inspiration Phase 3: customer boards, saves and PRIVATE reference uploads. Everything is owner-only by RLS; boards default to private.

create table if not exists public.customer_references (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  storage_path text not null unique,
  title text, description text,
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  privacy_status text not null default 'private' check (privacy_status in ('private')),   -- sharing with a business is added with booking attachment
  created_at timestamptz not null default now()
);
create index if not exists customer_references_user_idx on public.customer_references (user_id, created_at desc);
alter table public.customer_references enable row level security;
create policy customer_references_own on public.customer_references for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and storage_path like auth.uid()::text || '/%');

create table if not exists public.inspiration_boards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  visibility text not null default 'private' check (visibility in ('private','link')),
  share_token uuid not null default gen_random_uuid(),
  is_default boolean not null default false,
  cover_item_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists inspiration_boards_default_idx on public.inspiration_boards (user_id) where is_default;
create unique index if not exists inspiration_boards_token_idx on public.inspiration_boards (share_token);
create index if not exists inspiration_boards_user_idx on public.inspiration_boards (user_id, updated_at desc);
create trigger inspiration_boards_updated before update on public.inspiration_boards for each row execute function public.set_updated_at();
alter table public.inspiration_boards enable row level security;
create policy inspiration_boards_own on public.inspiration_boards for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.inspiration_board_items (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.inspiration_boards(id) on delete cascade,
  post_id uuid references public.inspiration_media(id) on delete cascade,
  reference_id uuid references public.customer_references(id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (reference_id is null)),
  unique (board_id, post_id), unique (board_id, reference_id)
);
create index if not exists inspiration_board_items_board_idx on public.inspiration_board_items (board_id, position);
create index if not exists inspiration_board_items_post_idx on public.inspiration_board_items (post_id);
alter table public.inspiration_boards add constraint inspiration_boards_cover_fk
  foreign key (cover_item_id) references public.inspiration_board_items(id) on delete set null;
alter table public.inspiration_board_items enable row level security;
create policy inspiration_board_items_own on public.inspiration_board_items for all
  using (exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid()))
  with check (
    exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid())
    -- only PUBLISHED portfolio posts of published businesses can be saved; references must be the saver's own
    and (post_id is null or exists (select 1 from public.inspiration_media m where m.id = post_id and m.status = 'published' and public.is_published_business(m.business_id)))
    and (reference_id is null or exists (select 1 from public.customer_references r where r.id = reference_id and r.user_id = auth.uid())));

-- ───────── abuse limits ─────────
create or replace function public._inspiration_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'inspiration_boards' then
    if (select count(*) from public.inspiration_boards where user_id = new.user_id) >= 50 then raise exception 'You can have up to 50 boards.'; end if;
  elsif tg_table_name = 'inspiration_board_items' then
    if (select count(*) from public.inspiration_board_items where board_id = new.board_id) >= 500 then raise exception 'A board can hold up to 500 items.'; end if;
  elsif tg_table_name = 'customer_references' then
    if (select count(*) from public.customer_references where user_id = new.user_id) >= 200 then raise exception 'You have reached the limit of 200 saved references.'; end if;
    if (select count(*) from public.customer_references where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
      raise exception 'Too many uploads in the last hour. Please try again later.'; end if;
  end if;
  return new;
end $$;
create trigger inspiration_boards_limit before insert on public.inspiration_boards for each row execute function public._inspiration_limits();
create trigger inspiration_items_limit before insert on public.inspiration_board_items for each row execute function public._inspiration_limits();
create trigger customer_references_limit before insert on public.customer_references for each row execute function public._inspiration_limits();

-- ───────── RPCs (invoker: RLS applies) ─────────
-- One-tap save: into the chosen board, or the caller's default "Saved" board (created on first use).
create or replace function public.save_post_to_board(p_post uuid, p_board uuid default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_board uuid := p_board;
begin
  if auth.uid() is null then raise exception 'Sign in to save inspiration.'; end if;
  if v_board is null then
    select id into v_board from public.inspiration_boards where user_id = auth.uid() and is_default;
    if v_board is null then insert into public.inspiration_boards (title, is_default) values ('Saved', true) returning id into v_board; end if;
  end if;
  insert into public.inspiration_board_items (board_id, post_id, position)
    values (v_board, p_post, coalesce((select max(position) + 1 from public.inspiration_board_items where board_id = v_board), 0))
    on conflict (board_id, post_id) do nothing;
  update public.inspiration_boards set updated_at = now() where id = v_board;
  return v_board;
end $$;

create or replace function public.reorder_board_items(p_board uuid, p_ids uuid[]) returns void
language sql security invoker set search_path = public as $$
  update public.inspiration_board_items i set position = o.ord - 1
    from unnest(p_ids) with ordinality as o(id, ord) where i.id = o.id and i.board_id = p_board;
$$;

-- Switching to a shareable link issues a NEW token each time, so old links stop working.
create or replace function public.set_board_visibility(p_board uuid, p_visibility text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_token uuid;
begin
  if p_visibility not in ('private','link') then raise exception 'invalid visibility'; end if;
  update public.inspiration_boards set visibility = p_visibility,
         share_token = case when p_visibility = 'link' then gen_random_uuid() else share_token end
   where id = p_board and user_id = auth.uid() returning share_token into v_token;
  if not found then raise exception 'Board not found.'; end if;
  return v_token;
end $$;

-- The owner's board contents. Posts that were unpublished since saving come back as available = false (no image/details leak).
create or replace function public.get_board_items(p_board uuid)
returns table (item_id uuid, pos integer, post_id uuid, available boolean, image_url text, title text, business_name text, business_slug text,
               reference_id uuid, reference_path text, reference_title text)
language sql stable security invoker set search_path = public as $$
  select i.id, i.position, i.post_id, (i.reference_id is not null or p.id is not null),
         p.image_url, coalesce(p.title, p.caption), b.name, b.slug, i.reference_id, r.storage_path, r.title
    from public.inspiration_board_items i
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
    left join public.customer_references r on r.id = i.reference_id
   where i.board_id = p_board
   order by i.position, i.created_at;
$$;

-- Public read of a link-shared board: PUBLISHED posts only. Customer references are never exposed through a link.
create or replace function public.get_shared_board(p_token uuid)
returns table (board_title text, board_description text, post_id uuid, image_url text, title text, business_name text, business_slug text)
language sql stable security definer set search_path = public as $$
  select bd.title, bd.description, p.id, p.image_url, coalesce(p.title, p.caption), b.name, b.slug
    from public.inspiration_boards bd
    left join public.inspiration_board_items i on i.board_id = bd.id and i.post_id is not null
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
   where bd.share_token = p_token and bd.visibility = 'link' and (i.id is null or (p.id is not null and b.id is not null))
   order by i.position;
$$;
grant execute on function public.save_post_to_board(uuid,uuid), public.reorder_board_items(uuid,uuid[]), public.set_board_visibility(uuid,text),
  public.get_board_items(uuid) to authenticated;
revoke execute on function public.save_post_to_board(uuid,uuid), public.reorder_board_items(uuid,uuid[]), public.set_board_visibility(uuid,text),
  public.get_board_items(uuid) from anon, public;
grant execute on function public.get_shared_board(uuid) to anon, authenticated;

-- ───────── private storage for customer references ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-references', 'customer-references', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy customer_refs_read on storage.objects for select to authenticated
  using (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);
create policy customer_refs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);
create policy customer_refs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'customer-references' and (storage.foldername(name))[1] = auth.uid()::text);
