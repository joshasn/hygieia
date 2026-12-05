-- AI Studio Phase 1: Create My Look (nails first). See docs/AI_STUDIO_PLAN.md.
-- Design rules: customers can READ their own rows; every write that costs money or changes quota goes through service-role-only functions
-- called by the trusted server (src/app/api/studio/*). Files live in a PRIVATE bucket. Nothing here is ever public.

-- ───────── configuration (data, not code) ─────────
create table if not exists public.ai_studio_categories (
  slug text primary key, name text not null, is_active boolean not null default false, sort_order integer not null default 0
);
insert into public.ai_studio_categories (slug, name, is_active, sort_order) values
  ('nails', 'Nails', true, 1), ('hair', 'Hair', false, 2), ('lashes', 'Lashes', false, 3), ('tattoos', 'Tattoos', false, 4)
on conflict (slug) do nothing;

create table if not exists public.ai_studio_limits (
  tier text primary key, monthly_generations integer not null check (monthly_generations >= 0), daily_generations integer not null check (daily_generations >= 0)
);
insert into public.ai_studio_limits (tier, monthly_generations, daily_generations) values ('free', 5, 3) on conflict (tier) do nothing;

-- key/value switches. 'enabled' is the global kill switch; 'consent_version' is the disclosure version customers must have accepted.
create table if not exists public.ai_studio_settings (key text primary key, value jsonb not null);
insert into public.ai_studio_settings (key, value) values ('enabled', 'true'::jsonb), ('consent_version', '1'::jsonb) on conflict (key) do nothing;

alter table public.ai_studio_categories enable row level security;
alter table public.ai_studio_limits enable row level security;
alter table public.ai_studio_settings enable row level security;
revoke all on public.ai_studio_categories, public.ai_studio_limits, public.ai_studio_settings from anon, authenticated;
grant select on public.ai_studio_categories to authenticated;
create policy ai_studio_categories_read on public.ai_studio_categories for select to authenticated using (true);

-- ───────── consent to send content to the AI provider ─────────
create table if not exists public.ai_studio_consents (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version integer not null, accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.ai_studio_consents enable row level security;
revoke all on public.ai_studio_consents from anon, authenticated;
grant select on public.ai_studio_consents to authenticated;
create policy ai_studio_consents_own on public.ai_studio_consents for select to authenticated using (user_id = auth.uid());

-- ───────── sessions, generations, saved designs, usage ─────────
create table if not exists public.ai_studio_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null references public.ai_studio_categories(slug),
  mode text not null default 'create_look' check (mode in ('create_look')),   -- 'try_on' is added by a later phase
  title text, status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ai_studio_sessions_user_idx on public.ai_studio_sessions (user_id, updated_at desc);

create table if not exists public.ai_studio_generations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ai_studio_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_generation_id uuid references public.ai_studio_generations(id) on delete set null,
  generation_type text not null check (generation_type in ('create','refine')),
  category text not null references public.ai_studio_categories(slug),
  provider text not null, model text not null,
  title text,
  input_description text check (char_length(input_description) <= 1000),
  preferences jsonb not null default '{}'::jsonb,
  prompt text not null,
  reference_id uuid references public.customer_references(id) on delete set null,
  output_path text,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  error_code text, error_message text,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 80),
  duration_ms integer,
  created_at timestamptz not null default now(), started_at timestamptz, completed_at timestamptz,
  constraint ai_generation_done_has_output check (status <> 'completed' or output_path is not null)
);
create unique index if not exists ai_studio_generations_idem_uq on public.ai_studio_generations (user_id, idempotency_key);
create index if not exists ai_studio_generations_user_idx on public.ai_studio_generations (user_id, created_at desc);
create index if not exists ai_studio_generations_session_idx on public.ai_studio_generations (session_id, created_at);

create table if not exists public.ai_studio_saved_designs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  generation_id uuid not null references public.ai_studio_generations(id) on delete cascade,
  title text, created_at timestamptz not null default now(),
  unique (user_id, generation_id)
);

create table if not exists public.ai_studio_generation_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  generation_id uuid references public.ai_studio_generations(id) on delete set null,   -- usage history survives deleting the design
  provider text not null, model text not null,
  usage_units numeric not null default 1, estimated_cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_studio_usage_user_idx on public.ai_studio_generation_usage (user_id, created_at desc);

alter table public.ai_studio_sessions enable row level security;
alter table public.ai_studio_generations enable row level security;
alter table public.ai_studio_saved_designs enable row level security;
alter table public.ai_studio_generation_usage enable row level security;
revoke all on public.ai_studio_sessions, public.ai_studio_generations, public.ai_studio_saved_designs, public.ai_studio_generation_usage from anon, authenticated;
grant select on public.ai_studio_sessions, public.ai_studio_generations, public.ai_studio_generation_usage to authenticated;
grant select, insert, delete on public.ai_studio_saved_designs to authenticated;
create policy ai_studio_sessions_own on public.ai_studio_sessions for select to authenticated using (user_id = auth.uid());
create policy ai_studio_generations_own on public.ai_studio_generations for select to authenticated using (user_id = auth.uid());
create policy ai_studio_usage_own on public.ai_studio_generation_usage for select to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_read on public.ai_studio_saved_designs for select to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_delete on public.ai_studio_saved_designs for delete to authenticated using (user_id = auth.uid());
create policy ai_studio_saved_own_insert on public.ai_studio_saved_designs for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.ai_studio_generations g where g.id = generation_id and g.user_id = auth.uid() and g.status = 'completed'));

-- ───────── private storage: written ONLY by the server (service role); the owner can read and delete their own folder ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-studio', 'ai-studio', false, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy ai_studio_files_read on storage.objects for select to authenticated
  using (bucket_id = 'ai-studio' and (storage.foldername(name))[1] = auth.uid()::text);
create policy ai_studio_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ai-studio' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────── customer-facing functions ─────────
create or replace function public._studio_setting(p_key text) returns jsonb language sql stable security definer set search_path = public as $$
  select value from public.ai_studio_settings where key = p_key $$;
-- every customer is 'free' until a subscription tier exists; the limits themselves live in ai_studio_limits
create or replace function public._studio_tier(p_user uuid) returns text language sql stable as $$ select 'free'::text $$;

create or replace function public.studio_usage()
returns table (tier text, monthly_limit integer, monthly_used integer, daily_limit integer, daily_used integer, resets_at timestamptz, enabled boolean, consent_version integer, consented boolean)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); t text; l public.ai_studio_limits; v integer;
begin
  if uid is null then return; end if;
  t := public._studio_tier(uid); select * into l from public.ai_studio_limits where ai_studio_limits.tier = t;
  v := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
  return query select t, l.monthly_generations,
    (select count(*)::int from public.ai_studio_generations g where g.user_id = uid and g.created_at >= date_trunc('month', now())
       and (g.status = 'completed' or (g.status in ('pending','processing') and g.created_at > now() - interval '5 minutes'))),
    l.daily_generations,
    (select count(*)::int from public.ai_studio_generations g where g.user_id = uid and g.created_at >= date_trunc('day', now())
       and (g.status = 'completed' or (g.status in ('pending','processing') and g.created_at > now() - interval '5 minutes'))),
    date_trunc('month', now()) + interval '1 month',
    coalesce((public._studio_setting('enabled'))::text::boolean, false), v,
    exists (select 1 from public.ai_studio_consents c where c.user_id = uid and c.version >= v);
end $$;

create or replace function public.studio_accept_consent() returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v integer := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  insert into public.ai_studio_consents (user_id, version) values (uid, v) on conflict do nothing;
end $$;

-- Deleting returns the storage paths so the app can remove the files. Descendant designs keep their own images (parent link is just cleared).
create or replace function public.studio_delete_generation(p_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p text;
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  delete from public.ai_studio_generations where id = p_id and user_id = uid returning output_path into p;
  if not found then raise exception 'Design not found.'; end if;
  return case when p is null then '{}'::text[] else array[p] end;
end $$;
create or replace function public.studio_delete_session(p_id uuid) returns text[] language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); paths text[];
begin
  if uid is null then raise exception 'Sign in to use AI Studio.'; end if;
  if not exists (select 1 from public.ai_studio_sessions where id = p_id and user_id = uid) then raise exception 'Session not found.'; end if;
  select coalesce(array_agg(output_path) filter (where output_path is not null), '{}') into paths from public.ai_studio_generations where session_id = p_id and user_id = uid;
  delete from public.ai_studio_sessions where id = p_id and user_id = uid;
  return paths;
end $$;

-- ───────── server-only functions (service role). They take the user id explicitly because the server has already verified the token. ─────────
create or replace function public.studio_begin_generation(
  p_user uuid, p_session uuid, p_category text, p_type text, p_parent uuid, p_title text, p_description text, p_prefs jsonb, p_prompt text,
  p_reference uuid, p_key text, p_provider text, p_model text)
returns table (generation_id uuid, session_id uuid, status text, reused boolean, error_code text)
language plpgsql security definer set search_path = public as $$
declare g public.ai_studio_generations; s uuid; l public.ai_studio_limits; v integer; mth integer; dly integer; busy integer; par public.ai_studio_generations;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 7));          -- serialises one user's requests: quota can't be bypassed by parallel calls
  select * into g from public.ai_studio_generations x where x.user_id = p_user and x.idempotency_key = p_key;
  if found then return query select g.id, g.session_id, g.status, true, null::text; return; end if;

  if not coalesce((public._studio_setting('enabled'))::text::boolean, false) then return query select null::uuid, null::uuid, null::text, false, 'studio_disabled'; return; end if;
  if not exists (select 1 from public.ai_studio_categories c where c.slug = p_category and c.is_active) then return query select null::uuid, null::uuid, null::text, false, 'category_unavailable'; return; end if;
  if p_type not in ('create','refine') then return query select null::uuid, null::uuid, null::text, false, 'bad_request'; return; end if;

  v := coalesce((public._studio_setting('consent_version'))::text::integer, 1);
  if not exists (select 1 from public.ai_studio_consents c where c.user_id = p_user and c.version >= v) then return query select null::uuid, null::uuid, null::text, false, 'consent_required'; return; end if;

  if p_reference is not null and not exists (select 1 from public.customer_references r where r.id = p_reference and r.user_id = p_user) then
    return query select null::uuid, null::uuid, null::text, false, 'reference_not_found'; return; end if;

  if p_type = 'refine' then
    select * into par from public.ai_studio_generations x where x.id = p_parent and x.user_id = p_user and x.status = 'completed' and x.output_path is not null;
    if not found then return query select null::uuid, null::uuid, null::text, false, 'parent_not_found'; return; end if;
    s := par.session_id;
  elsif p_session is not null then
    select id into s from public.ai_studio_sessions x where x.id = p_session and x.user_id = p_user and x.category = p_category;
    if s is null then return query select null::uuid, null::uuid, null::text, false, 'session_not_found'; return; end if;
  end if;

  select * into l from public.ai_studio_limits where tier = public._studio_tier(p_user);
  select count(*)::int into busy from public.ai_studio_generations x where x.user_id = p_user and x.status in ('pending','processing') and x.created_at > now() - interval '5 minutes';
  if busy >= 1 then return query select null::uuid, null::uuid, null::text, false, 'busy'; return; end if;
  select count(*)::int into mth from public.ai_studio_generations x where x.user_id = p_user and x.created_at >= date_trunc('month', now()) and x.status = 'completed';
  if mth >= l.monthly_generations then return query select null::uuid, null::uuid, null::text, false, 'limit_monthly'; return; end if;
  select count(*)::int into dly from public.ai_studio_generations x where x.user_id = p_user and x.created_at >= date_trunc('day', now()) and x.status = 'completed';
  if dly >= l.daily_generations then return query select null::uuid, null::uuid, null::text, false, 'limit_daily'; return; end if;

  if s is null then
    insert into public.ai_studio_sessions (user_id, category, title) values (p_user, p_category, left(coalesce(nullif(p_title, ''), nullif(p_description, ''), 'My look'), 80)) returning id into s;
  else
    update public.ai_studio_sessions set updated_at = now() where id = s;
  end if;
  insert into public.ai_studio_generations (session_id, user_id, parent_generation_id, generation_type, category, provider, model, title, input_description, preferences, prompt, reference_id, idempotency_key)
  values (s, p_user, case when p_type = 'refine' then p_parent end, p_type, p_category, p_provider, p_model, left(p_title, 80), left(p_description, 1000), coalesce(p_prefs, '{}'::jsonb), p_prompt, p_reference, p_key)
  returning * into g;
  return query select g.id, g.session_id, g.status, false, null::text;
end $$;

create or replace function public.studio_mark_processing(p_id uuid) returns void language sql security definer set search_path = public as $$
  update public.ai_studio_generations set status = 'processing', started_at = now() where id = p_id and status = 'pending' $$;

-- Usage is recorded ONLY when an image was really produced, so failed requests are never charged against the quota.
create or replace function public.studio_complete_generation(p_id uuid, p_path text, p_duration_ms integer, p_units numeric, p_cost numeric) returns boolean
language plpgsql security definer set search_path = public as $$
declare g public.ai_studio_generations;
begin
  update public.ai_studio_generations set status = 'completed', output_path = p_path, duration_ms = p_duration_ms, completed_at = now(), error_code = null, error_message = null
   where id = p_id and status in ('pending','processing') returning * into g;
  if not found then return false; end if;
  insert into public.ai_studio_generation_usage (user_id, generation_id, provider, model, usage_units, estimated_cost_usd) values (g.user_id, g.id, g.provider, g.model, p_units, p_cost);
  return true;
end $$;

create or replace function public.studio_fail_generation(p_id uuid, p_code text, p_message text) returns void language sql security definer set search_path = public as $$
  update public.ai_studio_generations set status = 'failed', error_code = left(p_code, 60), error_message = left(p_message, 300), completed_at = now()
   where id = p_id and status in ('pending','processing') $$;

-- ───────── Inspiration boards: a generated design is a third kind of board item ─────────
alter table public.inspiration_board_items add column if not exists generation_id uuid references public.ai_studio_generations(id) on delete cascade;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.inspiration_board_items'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%post_id%reference_id%' loop
    execute format('alter table public.inspiration_board_items drop constraint %I', c);
  end loop;
end $$;
alter table public.inspiration_board_items add constraint inspiration_board_items_one_source
  check ((post_id is not null)::int + (reference_id is not null)::int + (generation_id is not null)::int = 1);
create unique index if not exists inspiration_board_items_gen_uq on public.inspiration_board_items (board_id, generation_id) where generation_id is not null;

drop policy if exists inspiration_board_items_own on public.inspiration_board_items;
create policy inspiration_board_items_own on public.inspiration_board_items for all
  using (exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid()))
  with check (
    exists (select 1 from public.inspiration_boards b where b.id = board_id and b.user_id = auth.uid())
    and (post_id is null or exists (select 1 from public.inspiration_media m where m.id = post_id and m.status = 'published' and public.is_published_business(m.business_id)))
    and (reference_id is null or exists (select 1 from public.customer_references r where r.id = reference_id and r.user_id = auth.uid()))
    and (generation_id is null or exists (select 1 from public.ai_studio_generations g where g.id = generation_id and g.user_id = auth.uid() and g.status = 'completed')));

drop function if exists public.get_board_items(uuid);
create or replace function public.get_board_items(p_board uuid)
returns table (item_id uuid, pos integer, post_id uuid, available boolean, image_url text, title text, business_name text, business_slug text,
               reference_id uuid, reference_path text, reference_title text, generation_id uuid, generation_path text, generation_title text)
language sql stable security invoker set search_path = public as $$
  select i.id, i.position, i.post_id, (i.reference_id is not null or i.generation_id is not null or p.id is not null),
         p.image_url, coalesce(p.title, p.caption), b.name, b.slug, i.reference_id, r.storage_path, r.title, i.generation_id, g.output_path, g.title
    from public.inspiration_board_items i
    left join public.inspiration_media p on p.id = i.post_id and p.status = 'published'
    left join public.businesses b on b.id = p.business_id and b.is_published and b.status = 'active'
    left join public.customer_references r on r.id = i.reference_id
    left join public.ai_studio_generations g on g.id = i.generation_id
   where i.board_id = p_board
   order by i.position, i.created_at;
$$;
revoke execute on function public.get_board_items(uuid) from anon, public;
grant execute on function public.get_board_items(uuid) to authenticated;

-- ───────── Sharing a design with a business (explicit, attached to a live booking) ─────────
alter table public.booking_references add column if not exists generation_id uuid references public.ai_studio_generations(id) on delete cascade;
alter table public.booking_references add column if not exists generation_path text;     -- copied at share time so the business never needs to read the generations table
alter table public.booking_references add column if not exists generation_title text;
alter table public.booking_references drop constraint if exists booking_references_one_source;
alter table public.booking_references add constraint booking_references_one_source
  check ((post_id is not null)::int + (reference_id is not null)::int + (generation_id is not null)::int = 1);
create unique index if not exists booking_references_gen_uq on public.booking_references (appointment_id, generation_id) where generation_id is not null;

-- Only people who can already read that booking can read the image, and only while the reference exists.
create policy ai_studio_files_booking_read on storage.objects for select to authenticated
  using (bucket_id = 'ai-studio' and exists (select 1 from public.booking_references br where br.generation_path = storage.objects.name));

create or replace function public.attach_booking_design(p_appointment uuid, p_generation uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; g public.ai_studio_generations;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment', 'confirmed') then raise exception 'booking_not_active'; end if;
  select * into g from public.ai_studio_generations x where x.id = p_generation and x.user_id = uid and x.status = 'completed' and x.output_path is not null;
  if not found then raise exception 'Design not found.'; end if;
  insert into public.booking_references (appointment_id, user_id, generation_id, generation_path, generation_title)
  values (a.id, uid, g.id, g.output_path, coalesce(g.title, 'AI-generated design')) on conflict do nothing;
  return (select count(*)::int from public.booking_references where appointment_id = a.id);
end $$;

drop function if exists public.get_booking_references(uuid);
create or replace function public.get_booking_references(p_appointment uuid)
returns table (id uuid, post_id uuid, reference_id uuid, image_url text, title text, business_name text, business_slug text,
               post_available boolean, reference_path text, reference_title text, created_at timestamptz,
               generation_id uuid, generation_path text, generation_title text)
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_team boolean;
begin
  if uid is null then return; end if;
  select * into a from public.appointments x where x.id = p_appointment;
  if not found then return; end if;
  v_team := coalesce(public.has_perm(a.business_id, 'view_all_appointments'), false) or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false);
  if a.customer_user_id <> uid and not v_team then return; end if;
  return query
    select br.id, br.post_id, br.reference_id,
           case when ok.visible then m.image_url end, case when ok.visible then coalesce(m.title, m.caption) end,
           case when ok.visible then b.name end, case when ok.visible then b.slug::text end,
           (br.post_id is null) or ok.visible,
           r.storage_path, r.title, br.created_at, br.generation_id, br.generation_path, br.generation_title
      from public.booking_references br
      left join public.inspiration_media m on m.id = br.post_id
      left join public.businesses b on b.id = m.business_id
      left join public.customer_references r on r.id = br.reference_id
      cross join lateral (select (m.status = 'published' and b.is_published and b.status = 'active') or (v_team and m.business_id = a.business_id) as visible) ok
     where br.appointment_id = a.id
     order by br.created_at;
end $$;

-- ───────── grants ─────────
revoke all on function public._studio_setting(text), public._studio_tier(uuid) from public, anon, authenticated;
revoke all on function public.studio_usage(), public.studio_accept_consent(), public.studio_delete_generation(uuid), public.studio_delete_session(uuid),
  public.attach_booking_design(uuid, uuid), public.get_booking_references(uuid) from public, anon;
grant execute on function public.studio_usage(), public.studio_accept_consent(), public.studio_delete_generation(uuid), public.studio_delete_session(uuid),
  public.attach_booking_design(uuid, uuid), public.get_booking_references(uuid) to authenticated;
revoke all on function public.studio_begin_generation(uuid, uuid, text, text, uuid, text, text, jsonb, text, uuid, text, text, text),
  public.studio_mark_processing(uuid), public.studio_complete_generation(uuid, text, integer, numeric, numeric), public.studio_fail_generation(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.studio_begin_generation(uuid, uuid, text, text, uuid, text, text, jsonb, text, uuid, text, text, text),
  public.studio_mark_processing(uuid), public.studio_complete_generation(uuid, text, integer, numeric, numeric), public.studio_fail_generation(uuid, text, text) to service_role;
