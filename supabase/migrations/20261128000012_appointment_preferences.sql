-- Pre-Appointment Preferences. Additive only. Reference images reuse booking_references (private, shared with the business only while attached).
-- All writes go through the RPCs below; nobody writes these tables directly.

insert into public.business_categories (slug, name, sort_order) values
  ('tattoos','Tattoos',7), ('massage','Massage',8), ('pet-grooming','Pet grooming',9), ('auto-detailing','Auto detailing',10)
on conflict (slug) do nothing;

-- ───────────────────────── tables ─────────────────────────
create table if not exists public.appointment_preferences (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_user_id uuid not null,
  service_id uuid,
  category text not null default 'other',
  styles text[] not null default '{}' check (coalesce(array_length(styles, 1), 0) <= 6),
  options jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object' and length(options::text) <= 4000),
  expectation text check (expectation is null or expectation in ('close_to_reference', 'open_to_recommendations', 'decide_on_arrival')),
  notes text check (notes is null or length(notes) <= 1000),
  reviewed_at timestamptz,
  reviewed_by uuid,
  last_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointment_preferences_business_idx on public.appointment_preferences (business_id, created_at desc);

-- What a business offers customers to pick from. No row = category defaults. Enabled/choices only narrow what customers see.
create table if not exists public.business_preference_options (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category text not null,
  field_key text not null check (length(field_key) between 1 and 40),
  enabled boolean not null default true,
  choices text[] not null default '{}' check (coalesce(array_length(choices, 1), 0) <= 24),
  updated_at timestamptz not null default now(),
  unique (business_id, category, field_key)
);

alter table public.appointment_preferences enable row level security;
alter table public.business_preference_options enable row level security;

create or replace function public._can_see_appointment(a public.appointments) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    a.customer_user_id = auth.uid()
    or coalesce(public.has_perm(a.business_id, 'view_all_appointments'), false)
    or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false));
$$;

drop policy if exists appointment_preferences_read on public.appointment_preferences;
create policy appointment_preferences_read on public.appointment_preferences for select using (
  customer_user_id = auth.uid()
  or public.has_perm(business_id, 'view_all_appointments')
  or exists (select 1 from public.appointments a where a.id = appointment_id and a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id)));

drop policy if exists preference_options_read on public.business_preference_options;
create policy preference_options_read on public.business_preference_options for select to authenticated using (true);

revoke insert, update, delete on public.appointment_preferences, public.business_preference_options from anon, authenticated;

-- ───────────────────────── RPCs ─────────────────────────
create or replace function public.save_appointment_preferences(p_appointment uuid, p_styles text[], p_options jsonb, p_expectation text, p_notes text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_cat text; k text; v jsonb; x text; cfg public.business_preference_options;
        existing public.appointment_preferences; v_imgs int; v_new boolean; v_notify boolean; v_title text;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id is distinct from uid then raise exception 'forbidden'; end if;
  if a.status not in ('pending_payment', 'confirmed') or a.starts_at <= now() then raise exception 'Preferences can only be changed before the appointment starts.'; end if;
  p_options := coalesce(p_options, '{}'::jsonb);
  if jsonb_typeof(p_options) <> 'object' or length(p_options::text) > 4000 then raise exception 'Invalid preferences.'; end if;
  if coalesce(array_length(p_styles, 1), 0) > 6 then raise exception 'Choose up to 6 styles.'; end if;
  p_notes := nullif(btrim(coalesce(p_notes, '')), '');
  if p_notes is not null and length(p_notes) > 1000 then raise exception 'Notes can be up to 1000 characters.'; end if;
  if p_expectation is not null and p_expectation not in ('close_to_reference', 'open_to_recommendations', 'decide_on_arrival') then raise exception 'Invalid expectation.'; end if;

  select coalesce(c.slug, 'other') into v_cat from public.services s left join public.business_categories c on c.id = s.category_id where s.id = a.service_id;
  v_cat := coalesce(v_cat, 'other');

  -- Respect what this business offers: disabled fields are refused, and where the business lists choices only those are accepted.
  for k, v in select * from jsonb_each(p_options) loop
    select * into cfg from public.business_preference_options where business_id = a.business_id and category = v_cat and field_key = k;
    if found and not cfg.enabled then raise exception 'This business doesn''t use the option "%".', k; end if;
    if found and coalesce(array_length(cfg.choices, 1), 0) > 0 then
      for x in select jsonb_array_elements_text(case when jsonb_typeof(v) = 'array' then v else jsonb_build_array(v #>> '{}') end) loop
        if x is not null and not (x = any(cfg.choices)) then raise exception 'That choice isn''t offered for "%".', k; end if;
      end loop;
    end if;
  end loop;

  select * into existing from public.appointment_preferences where appointment_id = a.id;
  v_new := not found;
  select count(*) into v_imgs from public.booking_references where appointment_id = a.id;

  insert into public.appointment_preferences (appointment_id, business_id, customer_user_id, service_id, category, styles, options, expectation, notes)
  values (a.id, a.business_id, uid, a.service_id, v_cat, coalesce(p_styles, '{}'), p_options, p_expectation, p_notes)
  on conflict (appointment_id) do update set styles = excluded.styles, options = excluded.options, expectation = excluded.expectation, notes = excluded.notes,
    category = excluded.category, service_id = excluded.service_id, reviewed_at = null, reviewed_by = null, updated_at = now();

  -- Tell the team once on creation, and at most every 30 minutes for edits (no spam).
  v_notify := v_new or existing.last_notified_at is null or existing.last_notified_at < now() - interval '30 minutes';
  if v_notify then
    v_title := case when v_new then 'New appointment preferences' else 'Appointment preferences updated' end;
    perform public._notify_team(a.business_id, a.staff_id, 'preferences', v_title,
      case when v_imgs > 0 then format('A customer shared their preferences and %s reference image%s.', v_imgs, case when v_imgs = 1 then '' else 's' end) else 'A customer shared their preferences before their appointment.' end,
      a.id, uid);
    update public.appointment_preferences set last_notified_at = now() where appointment_id = a.id;
  end if;
  return jsonb_build_object('ok', true, 'created', v_new);
end $$;

create or replace function public.get_appointment_preferences(p_appointment uuid)
returns table (appointment_id uuid, category text, styles text[], options jsonb, expectation text, notes text, reviewed_at timestamptz, reviewed_by_name text, updated_at timestamptz, image_count int)
language plpgsql stable security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments x where x.id = p_appointment;
  if not found or not public._can_see_appointment(a) then return; end if;
  return query select p.appointment_id, p.category, p.styles, p.options, p.expectation, p.notes, p.reviewed_at,
      (select pr.full_name from public.profiles pr where pr.id = p.reviewed_by), p.updated_at,
      (select count(*)::int from public.booking_references br where br.appointment_id = p.appointment_id)
    from public.appointment_preferences p where p.appointment_id = a.id;
end $$;

create or replace function public.mark_preferences_reviewed(p_appointment uuid, p_reviewed boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment;
  if not found then raise exception 'forbidden'; end if;
  -- the customer can see their own booking but is never allowed to mark it reviewed
  if not (coalesce(public.has_perm(a.business_id, 'manage_appointments'), false)
          or (coalesce(public.has_perm(a.business_id, 'mark_appointments'), false) and public._can_see_appointment(a))
          or coalesce(a.staff_id is not null and a.staff_id = public._my_staff_id(a.business_id), false)) then raise exception 'forbidden'; end if;
  update public.appointment_preferences set reviewed_at = case when p_reviewed then now() end, reviewed_by = case when p_reviewed then auth.uid() end
   where appointment_id = a.id;
end $$;

create or replace function public.set_preference_option(p_business uuid, p_category text, p_field text, p_enabled boolean, p_choices text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.has_perm(p_business, 'manage_services'), false) then raise exception 'forbidden'; end if;
  insert into public.business_preference_options (business_id, category, field_key, enabled, choices)
  values (p_business, p_category, p_field, coalesce(p_enabled, true), coalesce(p_choices, '{}'))
  on conflict (business_id, category, field_key) do update set enabled = excluded.enabled, choices = excluded.choices, updated_at = now();
end $$;

revoke all on function public.save_appointment_preferences(uuid, text[], jsonb, text, text), public.get_appointment_preferences(uuid),
  public.mark_preferences_reviewed(uuid, boolean), public.set_preference_option(uuid, text, text, boolean, text[]), public._can_see_appointment(public.appointments) from public, anon;
grant execute on function public.save_appointment_preferences(uuid, text[], jsonb, text, text), public.get_appointment_preferences(uuid),
  public.mark_preferences_reviewed(uuid, boolean), public.set_preference_option(uuid, text, text, boolean, text[]) to authenticated;
