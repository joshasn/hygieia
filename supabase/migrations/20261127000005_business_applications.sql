-- HYGIEIA — Business application & approval system
-- Rule: anyone can join as a customer; only approved applicants can operate a business.
-- Enforcement is in the database (RLS + SECURITY DEFINER workflow functions), never in the UI.
-- Requires migrations 0001–0004.

-- ───────────────────────── enums ─────────────────────────
do $$ begin create type public.application_status as enum
  ('draft','submitted','under_review','info_required','approved','rejected','suspended');
exception when duplicate_object then null; end $$;
do $$ begin create type public.business_type as enum
  ('solo_professional','home_based','salon','studio','multi_location');
exception when duplicate_object then null; end $$;
do $$ begin create type public.applicant_role as enum
  ('owner','co_owner','authorized_representative');
exception when duplicate_object then null; end $$;
do $$ begin create type public.review_action as enum
  ('submitted','review_started','info_requested','info_provided','approved','rejected','suspended','reinstated');
exception when duplicate_object then null; end $$;

-- ───────────────────────── admins ─────────────────────────
-- Rows are created ONLY by the database owner (SQL editor / service role). No client policy can insert.
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'reviewer' check (role in ('reviewer','admin')),
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
create policy admin_users_self_read on public.admin_users for select using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid() and role = 'admin');
$$;

create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id),
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
create policy audit_admin_read on public.admin_audit_log for select using (public.is_admin());

-- ───────────────────────── businesses: suspension state ─────────────────────────
alter table public.businesses
  add column if not exists status text not null default 'active' check (status in ('active','suspended')),
  add column if not exists suspension_reason text,
  add column if not exists suspended_at timestamptz;

-- A suspended business loses ALL operating rights: members, publishing, public visibility, bookings.
create or replace function public.is_business_member(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
                  where m.business_id = b and m.user_id = auth.uid() and z.status = 'active');
$$;
create or replace function public.has_business_role(b uuid, roles public.business_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m join public.businesses z on z.id = m.business_id
                  where m.business_id = b and m.user_id = auth.uid() and m.role = any(roles) and z.status = 'active');
$$;
create or replace function public.is_published_business(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = b and is_published and status = 'active');
$$;
-- Read-only: lets a suspended business's owner still SEE the business row (and why it's suspended).
create or replace function public.is_member_any_status(b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.business_members m where m.business_id = b and m.user_id = auth.uid());
$$;

drop policy if exists businesses_read on public.businesses;
create policy businesses_read on public.businesses for select
  using ((is_published and status = 'active') or public.is_member_any_status(id) or public.is_admin());

-- Membership changes: no direct inserts (invitations / approval only); owners can't mint other owners.
drop policy if exists members_insert on public.business_members;
drop policy if exists members_update on public.business_members;
drop policy if exists members_delete on public.business_members;
drop policy if exists members_read on public.business_members;
create policy members_read on public.business_members for select
  using (user_id = auth.uid() or public.is_business_member(business_id) or public.is_admin());
create policy members_update on public.business_members for update
  using (role <> 'owner' and public.has_business_role(business_id, array['owner']::public.business_role[]))
  with check (role in ('manager','staff') and public.has_business_role(business_id, array['owner']::public.business_role[]));
create policy members_delete on public.business_members for delete
  using (role <> 'owner' and (public.has_business_role(business_id, array['owner']::public.business_role[]) or user_id = auth.uid()));

-- Workspace creation is no longer self-service. Only admin_approve_application() creates businesses.
create or replace function public.create_business_workspace(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Business workspaces are created when a business application is approved.';
end $$;
revoke all on function public.create_business_workspace(text, text) from public, anon, authenticated;

-- ───────────────────────── verification policy (configurable data) ─────────────────────────
-- PROPOSED policy for review by the business/legal team — change rows, not code.
create table if not exists public.business_verification_requirements (
  id uuid primary key default gen_random_uuid(),
  business_type public.business_type not null,
  doc_type text not null,
  label text not null,
  description text,
  is_required boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  unique (business_type, doc_type)
);
alter table public.business_verification_requirements enable row level security;
create policy bvr_read on public.business_verification_requirements for select to authenticated using (is_active or public.is_admin());
create policy bvr_admin_write on public.business_verification_requirements for all
  using (public.is_super_admin()) with check (public.is_super_admin());

insert into public.business_verification_requirements (business_type, doc_type, label, description, is_required, sort_order) values
 ('solo_professional','government_id','Valid government-issued ID','Passport, driver''s license, UMID, PhilID or similar.',true,1),
 ('solo_professional','dti_registration','DTI business name registration','If you operate under a registered business name.',false,2),
 ('solo_professional','mayors_permit',E'Mayor''s / business permit','If your city requires one for your activity.',false,3),
 ('solo_professional','additional','Other supporting document','Certificates, portfolio links or anything else that helps us verify you.',false,9),

 ('home_based','government_id','Valid government-issued ID','Passport, driver''s license, UMID, PhilID or similar.',true,1),
 ('home_based','barangay_clearance','Barangay clearance or local permit','Proof you may operate from your home address.',true,2),
 ('home_based','dti_registration','DTI business name registration','If registered.',false,3),
 ('home_based','mayors_permit',E'Mayor''s / business permit','If applicable.',false,4),
 ('home_based','additional','Other supporting document',null,false,9),

 ('salon','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('salon','dti_or_sec','DTI or SEC registration','DTI (sole proprietorship) or SEC (partnership/corporation).',true,2),
 ('salon','mayors_permit',E'Mayor''s / business permit','Current permit for the salon location.',true,3),
 ('salon','bir_registration','BIR Certificate of Registration (Form 2303)','Recommended.',false,4),
 ('salon','additional','Other supporting document',null,false,9),

 ('studio','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('studio','dti_or_sec','DTI or SEC registration',null,true,2),
 ('studio','mayors_permit',E'Mayor''s / business permit',null,true,3),
 ('studio','bir_registration','BIR Certificate of Registration (Form 2303)','Recommended.',false,4),
 ('studio','additional','Other supporting document',null,false,9),

 ('multi_location','government_id','Valid government-issued ID of the owner/representative',null,true,1),
 ('multi_location','dti_or_sec','DTI or SEC registration',null,true,2),
 ('multi_location','mayors_permit',E'Mayor''s / business permit (main branch)',null,true,3),
 ('multi_location','bir_registration','BIR Certificate of Registration (Form 2303)',null,false,4),
 ('multi_location','additional','Other supporting document (e.g. list of branches)',null,false,9)
on conflict (business_type, doc_type) do nothing;

-- Applies to every business type when the applicant is not the owner.
-- (Checked in submit_application: authorized_representative must upload 'proof_of_authority'.)

-- ───────────────────────── applications ─────────────────────────
create table if not exists public.business_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  previous_application_id uuid references public.business_applications(id) on delete set null,
  status public.application_status not null default 'draft',

  -- Step 1 — applicant
  legal_name text,
  applicant_email text,
  applicant_phone text,
  applicant_city text,
  applicant_province text,
  applicant_role public.applicant_role,

  -- Step 2 — business
  business_name text,
  category_slugs text[] not null default '{}',
  description text,
  street_address text,
  barangay text,
  city_municipality text,
  province text,
  region text,
  business_phone text,
  business_email text,
  social_links jsonb not null default '{}',
  website text,

  -- Step 3 — details
  business_type public.business_type,
  team_size integer check (team_size is null or team_size between 1 and 10000),
  services_offered text[] not null default '{}',
  monthly_appointments_estimate integer check (monthly_appointments_estimate is null or monthly_appointments_estimate >= 0),
  operating_hours jsonb,                       -- [{weekday,opens,closes,is_closed}] ×7, Asia/Manila

  -- Step 5 — consent
  terms_accepted_at timestamptz,
  privacy_accepted_at timestamptz,
  terms_version text,

  -- workflow (writable only by the workflow functions)
  submitted_at timestamptz,
  review_started_at timestamptz,
  reviewed_at timestamptz,
  reviewer_id uuid references auth.users(id),
  decision_reason text,
  requested_info text,
  approved_at timestamptz,
  suspended_at timestamptz,
  business_id uuid references public.businesses(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),

  constraint applicant_phone_ph check (applicant_phone is null or applicant_phone ~ '^\+639\d{9}$'),
  constraint business_phone_fmt check (business_phone is null or business_phone ~ '^\+?[0-9 ()\-]{7,20}$')
);
-- One open application per person. Rejected/approved ones don't block a new application.
create unique index if not exists business_applications_one_open
  on public.business_applications (applicant_id) where status in ('draft','submitted','under_review','info_required');
create index if not exists business_applications_status_idx on public.business_applications (status, submitted_at);
create index if not exists business_applications_business_idx on public.business_applications (business_id);

alter table public.business_applications enable row level security;
create policy applications_read on public.business_applications for select using (applicant_id = auth.uid() or public.is_admin());
create policy applications_edit on public.business_applications for update
  using (applicant_id = auth.uid() and status in ('draft','info_required'))
  with check (applicant_id = auth.uid() and status in ('draft','info_required'));
create policy applications_delete_draft on public.business_applications for delete
  using (applicant_id = auth.uid() and status = 'draft');
-- No INSERT policy: applications are created through start_application().

create or replace function public.protect_application_columns()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.last_activity_at := now();
  if coalesce(current_setting('hygieia.workflow', true), '') <> 'on' then
    if new.status is distinct from old.status or new.applicant_id is distinct from old.applicant_id
       or new.submitted_at is distinct from old.submitted_at or new.review_started_at is distinct from old.review_started_at
       or new.reviewed_at is distinct from old.reviewed_at or new.reviewer_id is distinct from old.reviewer_id
       or new.decision_reason is distinct from old.decision_reason or new.requested_info is distinct from old.requested_info
       or new.approved_at is distinct from old.approved_at or new.suspended_at is distinct from old.suspended_at
       or new.business_id is distinct from old.business_id or new.previous_application_id is distinct from old.previous_application_id then
      raise exception 'These fields can only be changed through the review workflow.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_protect on public.business_applications;
create trigger applications_protect before update on public.business_applications
  for each row execute function public.protect_application_columns();

-- ───────────────────────── documents ─────────────────────────
create table if not exists public.business_application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.business_applications(id) on delete cascade,
  doc_type text not null,
  file_name text not null,
  storage_path text not null unique,           -- <application_id>/<uuid>-<file>
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp','image/heic')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (storage_path like application_id::text || '/%')
);
create index if not exists bad_app_idx on public.business_application_documents (application_id);
alter table public.business_application_documents enable row level security;
create policy bad_read on public.business_application_documents for select using (
  public.is_admin() or exists (select 1 from public.business_applications a where a.id = application_id and a.applicant_id = auth.uid()));
create policy bad_insert on public.business_application_documents for insert to authenticated with check (
  uploaded_by = auth.uid() and exists (select 1 from public.business_applications a
    where a.id = application_id and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));
create policy bad_delete on public.business_application_documents for delete using (
  exists (select 1 from public.business_applications a
    where a.id = application_id and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));

-- ───────────────────────── review history (append-only) ─────────────────────────
create table if not exists public.business_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.business_applications(id) on delete cascade,
  actor_id uuid references auth.users(id),
  action public.review_action not null,
  from_status public.application_status,
  to_status public.application_status,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists bar_app_idx on public.business_application_reviews (application_id, created_at);
alter table public.business_application_reviews enable row level security;
create policy bar_read on public.business_application_reviews for select using (
  public.is_admin() or exists (select 1 from public.business_applications a where a.id = application_id and a.applicant_id = auth.uid()));
-- No insert/update/delete policies: history is written only by the workflow functions.

-- ───────────────────────── notifications ─────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  application_id uuid references public.business_applications(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy notifications_own_read on public.notifications for select using (user_id = auth.uid());
create policy notifications_own_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.notifications from authenticated, anon;
grant update (read_at) on public.notifications to authenticated;     -- users may only mark as read

-- Push tokens: stored now; delivery (Expo push service) is wired in a later step.
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios','android')),
  created_at timestamptz not null default now()
);
alter table public.push_tokens enable row level security;
create policy push_tokens_own on public.push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- internal helpers (not callable by clients)
create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_app uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, type, title, body, application_id) values (p_user, p_type, p_title, p_body, p_app);
$$;
create or replace function public._log_review(p_app uuid, p_action public.review_action, p_from public.application_status, p_to public.application_status, p_reason text)
returns void language sql security definer set search_path = public as $$
  insert into public.business_application_reviews (application_id, actor_id, action, from_status, to_status, reason)
  values (p_app, auth.uid(), p_action, p_from, p_to, p_reason);
$$;
revoke all on function public._notify(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public._log_review(uuid, public.review_action, public.application_status, public.application_status, text) from public, anon, authenticated;

-- ───────────────────────── applicant workflow ─────────────────────────
-- Creates a draft. If p_previous is given (a rejected/approved application of the same user), its details are copied.
create or replace function public.start_application(p_previous uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_prev public.business_applications;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  perform set_config('hygieia.workflow', 'on', true);
  if exists (select 1 from public.business_applications where applicant_id = auth.uid()
              and status in ('draft','submitted','under_review','info_required')) then
    raise exception 'You already have an application in progress.';
  end if;
  if p_previous is not null then
    select * into v_prev from public.business_applications where id = p_previous and applicant_id = auth.uid();
    if not found then raise exception 'previous application not found'; end if;
    if v_prev.status not in ('rejected','approved') then raise exception 'You can only reuse a rejected or approved application.'; end if;
  end if;
  insert into public.business_applications (applicant_id, previous_application_id,
      legal_name, applicant_email, applicant_phone, applicant_city, applicant_province, applicant_role,
      business_name, category_slugs, description, street_address, barangay, city_municipality, province, region,
      business_phone, business_email, social_links, website, business_type, team_size, services_offered,
      monthly_appointments_estimate, operating_hours)
  values (auth.uid(), p_previous,
      v_prev.legal_name, v_prev.applicant_email, v_prev.applicant_phone, v_prev.applicant_city, v_prev.applicant_province, v_prev.applicant_role,
      case when v_prev.status = 'approved' then null else v_prev.business_name end,   -- a new business needs its own name
      coalesce(v_prev.category_slugs, '{}'), v_prev.description, v_prev.street_address, v_prev.barangay, v_prev.city_municipality, v_prev.province, v_prev.region,
      v_prev.business_phone, v_prev.business_email, coalesce(v_prev.social_links, '{}'), v_prev.website, v_prev.business_type, v_prev.team_size,
      coalesce(v_prev.services_offered, '{}'), v_prev.monthly_appointments_estimate, v_prev.operating_hours)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.submit_application(p_id uuid)
returns public.application_status language plpgsql security definer set search_path = public as $$
declare a public.business_applications; v_missing text[]; v_h jsonb; v_from public.application_status;
begin
  perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id and applicant_id = auth.uid() for update;
  if not found then raise exception 'application not found'; end if;
  if a.status not in ('draft','info_required') then raise exception 'This application can no longer be edited or submitted.'; end if;

  if coalesce(btrim(a.legal_name),'') = '' or coalesce(btrim(a.applicant_email),'') = '' or a.applicant_phone is null
     or coalesce(btrim(a.applicant_city),'') = '' or coalesce(btrim(a.applicant_province),'') = '' or a.applicant_role is null then
    raise exception 'Please complete the applicant information (step 1).';
  end if;
  if coalesce(btrim(a.business_name),'') = '' or coalesce(btrim(a.description),'') = '' or coalesce(btrim(a.street_address),'') = ''
     or coalesce(btrim(a.city_municipality),'') = '' or coalesce(btrim(a.province),'') = '' or coalesce(btrim(a.region),'') = ''
     or a.business_phone is null or cardinality(a.category_slugs) = 0 then
    raise exception 'Please complete the business information (step 2).';
  end if;
  if a.business_type is null or a.team_size is null or cardinality(a.services_offered) = 0 or a.operating_hours is null then
    raise exception 'Please complete the business details (step 3).';
  end if;
  if jsonb_typeof(a.operating_hours) <> 'array' or jsonb_array_length(a.operating_hours) <> 7 then
    raise exception 'Operating hours must cover all seven days.';
  end if;
  for v_h in select * from jsonb_array_elements(a.operating_hours) loop
    if not coalesce((v_h->>'is_closed')::boolean, false) then
      if (v_h->>'opens') is null or (v_h->>'closes') is null or (v_h->>'closes')::time <= (v_h->>'opens')::time then
        raise exception 'Operating hours are invalid for weekday %.', v_h->>'weekday';
      end if;
    end if;
  end loop;
  if a.terms_accepted_at is null or a.privacy_accepted_at is null then
    raise exception 'You must accept the business terms and privacy policy.';
  end if;

  select coalesce(array_agg(r.label order by r.sort_order), '{}') into v_missing
    from public.business_verification_requirements r
   where r.business_type = a.business_type and r.is_active and r.is_required
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = r.doc_type);
  if a.applicant_role = 'authorized_representative'
     and not exists (select 1 from public.business_application_documents d where d.application_id = a.id and d.doc_type = 'proof_of_authority') then
    v_missing := array_append(v_missing, 'Proof of authorization to represent the business'::text);
  end if;
  if cardinality(v_missing) > 0 then
    raise exception 'Missing required documents: %', array_to_string(v_missing, ', ');
  end if;

  v_from := a.status;
  update public.business_applications set status = 'submitted', submitted_at = now(), requested_info = null where id = a.id;
  perform public._log_review(a.id, case when v_from = 'info_required' then 'info_provided'::public.review_action else 'submitted'::public.review_action end, v_from, 'submitted', null);
  perform public._notify(a.applicant_id, 'application_submitted', 'Application received', 'Your business application has been received.', a.id);
  return 'submitted';
end $$;

-- ───────────────────────── admin workflow ─────────────────────────
create or replace function public._require_admin() returns void language plpgsql security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'forbidden'; end if; end $$;
revoke all on function public._require_admin() from public, anon, authenticated;

create or replace function public.admin_start_review(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status <> 'submitted' then raise exception 'Only submitted applications can enter review.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'under_review', reviewer_id = auth.uid(), review_started_at = now() where id = p_id;
  perform public._log_review(p_id, 'review_started', a.status, 'under_review', null);
  perform public._notify(a.applicant_id, 'application_under_review', 'Application under review', 'Our team is reviewing your application.', p_id);
end $$;

create or replace function public.admin_request_info(p_id uuid, p_message text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if coalesce(btrim(p_message),'') = '' then raise exception 'Describe the information you need.'; end if;
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review') then raise exception 'Information can only be requested on an open application.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'info_required', requested_info = p_message, reviewer_id = auth.uid(), reviewed_at = now() where id = p_id;
  perform public._log_review(p_id, 'info_requested', a.status, 'info_required', p_message);
  perform public._notify(a.applicant_id, 'application_info_required', 'More information needed', 'We need additional information before we can approve your business account.', p_id);
end $$;

create or replace function public.admin_reject_application(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required to reject an application.'; end if;
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review','info_required') then raise exception 'This application cannot be rejected in its current state.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot review your own application.'; end if;
  update public.business_applications set status = 'rejected', decision_reason = p_reason, reviewer_id = auth.uid(), reviewed_at = now() where id = p_id;
  perform public._log_review(p_id, 'rejected', a.status, 'rejected', p_reason);
  perform public._notify(a.applicant_id, 'application_rejected', 'Application not approved', 'Unfortunately, your application was not approved. You can review the reason and contact support if you have questions.', p_id);
end $$;

-- Approval is the ONLY way a business (and its owner membership) comes into existence.
create or replace function public.admin_approve_application(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.business_applications; v_biz uuid; v_slug text; v_plan uuid;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  select * into a from public.business_applications where id = p_id for update;
  if not found or a.status not in ('submitted','under_review') then raise exception 'Only submitted or in-review applications can be approved.'; end if;
  if a.business_id is not null then raise exception 'This application already created a business.'; end if;
  if a.applicant_id = auth.uid() then raise exception 'You cannot approve your own application.'; end if;

  v_slug := trim(both '-' from lower(regexp_replace(a.business_name, '[^a-zA-Z0-9]+', '-', 'g')));
  if v_slug = '' then v_slug := 'business'; end if;
  v_slug := v_slug || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 5);

  insert into public.businesses (slug, name, description, phone, email, region, province, city_municipality, barangay, street_address, is_published, created_by)
  values (v_slug, a.business_name, a.description, a.business_phone, a.business_email, a.region, a.province, a.city_municipality, a.barangay, a.street_address, false, a.applicant_id)
  returning id into v_biz;

  insert into public.business_members (business_id, user_id, role) values (v_biz, a.applicant_id, 'owner');
  select id into v_plan from public.plans where code = 'free';
  if v_plan is not null then insert into public.subscriptions (business_id, plan_id, status) values (v_biz, v_plan, 'active'); end if;
  insert into public.business_category_links (business_id, category_id)
    select v_biz, c.id from public.business_categories c where c.slug = any(a.category_slugs);
  insert into public.business_hours (business_id, weekday, opens, closes, is_closed)
    select v_biz, (h->>'weekday')::smallint, nullif(h->>'opens','')::time, nullif(h->>'closes','')::time, coalesce((h->>'is_closed')::boolean, false)
      from jsonb_array_elements(a.operating_hours) h;

  update public.business_applications set status = 'approved', reviewer_id = auth.uid(), reviewed_at = now(), approved_at = now(), business_id = v_biz, decision_reason = null where id = p_id;
  perform public._log_review(p_id, 'approved', a.status, 'approved', null);
  perform public._notify(a.applicant_id, 'application_approved', 'Business account approved', 'Congratulations! Your business account has been approved. You can now set up your HYGIEIA Business Workspace.', p_id);
  return v_biz;
end $$;

create or replace function public.admin_suspend_business(p_business uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications; r record;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required.'; end if;
  update public.businesses set status = 'suspended', is_published = false, suspension_reason = p_reason, suspended_at = now() where id = p_business and status = 'active';
  if not found then raise exception 'Business not found or already suspended.'; end if;
  for a in select * from public.business_applications where business_id = p_business loop
    update public.business_applications set status = 'suspended', suspended_at = now(), decision_reason = p_reason where id = a.id;
    perform public._log_review(a.id, 'suspended', a.status, 'suspended', p_reason);
  end loop;
  for r in select user_id from public.business_members where business_id = p_business and role in ('owner','manager') loop
    perform public._notify(r.user_id, 'business_suspended', 'Business account suspended', 'Your business account has been suspended. ' || p_reason, null);
  end loop;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details) values (auth.uid(), 'suspend_business', 'business', p_business, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.admin_reinstate_business(p_business uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.business_applications; r record;
begin
  perform public._require_admin(); perform set_config('hygieia.workflow', 'on', true);
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  update public.businesses set status = 'active', suspension_reason = null, suspended_at = null where id = p_business and status = 'suspended';
  if not found then raise exception 'Business is not suspended.'; end if;
  for a in select * from public.business_applications where business_id = p_business and status = 'suspended' loop
    update public.business_applications set status = 'approved', suspended_at = null, decision_reason = null where id = a.id;
    perform public._log_review(a.id, 'reinstated', 'suspended', 'approved', null);
  end loop;
  for r in select user_id from public.business_members where business_id = p_business and role in ('owner','manager') loop
    perform public._notify(r.user_id, 'business_reinstated', 'Business account reinstated', 'Your business account is active again.', null);
  end loop;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id) values (auth.uid(), 'reinstate_business', 'business', p_business);
end $$;

-- Change of ownership: admin-only, and the new owner must already hold an approved application.
create or replace function public.admin_transfer_ownership(p_business uuid, p_new_owner uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old uuid;
begin
  perform public._require_admin();
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'A reason is required.'; end if;
  if not exists (select 1 from public.business_applications where applicant_id = p_new_owner and status = 'approved') then
    raise exception 'The new owner must have an approved business application.';
  end if;
  select user_id into v_old from public.business_members where business_id = p_business and role = 'owner' limit 1;
  update public.business_members set role = 'manager' where business_id = p_business and role = 'owner';
  insert into public.business_members (business_id, user_id, role) values (p_business, p_new_owner, 'owner')
    on conflict (business_id, user_id) do update set role = 'owner';
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'transfer_ownership', 'business', p_business, jsonb_build_object('from', v_old, 'to', p_new_owner, 'reason', p_reason));
  perform public._notify(p_new_owner, 'ownership_transferred', 'You are now an owner', 'You have been made the owner of a HYGIEIA business.', null);
  if v_old is not null then perform public._notify(v_old, 'ownership_transferred', 'Ownership changed', 'You are no longer the owner of a HYGIEIA business. ' || p_reason, null); end if;
end $$;

-- Abandoned drafts: returns file paths so the caller can delete the stored objects too.
create or replace function public.admin_purge_abandoned_drafts(p_days integer default 30)
returns table (storage_path text) language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  create temp table _purged on commit drop as
    select d.storage_path from public.business_application_documents d join public.business_applications a on a.id = d.application_id
     where a.status = 'draft' and a.last_activity_at < now() - make_interval(days => p_days);
  delete from public.business_applications where status = 'draft' and last_activity_at < now() - make_interval(days => p_days);
  insert into public.admin_audit_log (admin_id, action, target_type, details) values (auth.uid(), 'purge_abandoned_drafts', 'application', jsonb_build_object('days', p_days));
  return query select * from _purged;
end $$;

-- ───────────────────────── staff invitations ─────────────────────────
create table if not exists public.business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email citext not null,
  role public.business_role not null default 'staff' check (role in ('manager','staff')),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.business_invitations enable row level security;
create policy invitations_read on public.business_invitations for select using (
  public.has_business_role(business_id, array['owner','manager']::public.business_role[])
  or email = (auth.jwt() ->> 'email')::citext);

create or replace function public.invite_staff(p_business uuid, p_email text, p_role public.business_role default 'staff')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.has_business_role(p_business, array['owner']::public.business_role[]) then raise exception 'Only the business owner can invite staff.'; end if;
  if p_role not in ('manager','staff') then raise exception 'Invitations can only grant manager or staff roles.'; end if;
  insert into public.business_invitations (business_id, email, role, invited_by) values (p_business, p_email, p_role, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.accept_invitation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare i public.business_invitations;
begin
  select * into i from public.business_invitations where id = p_id for update;
  if not found or i.status <> 'pending' or i.expires_at < now() then raise exception 'This invitation is no longer valid.'; end if;
  if i.email <> (auth.jwt() ->> 'email')::citext then raise exception 'This invitation was sent to a different email address.'; end if;
  if not exists (select 1 from public.businesses where id = i.business_id and status = 'active') then raise exception 'This business is not active.'; end if;
  insert into public.business_members (business_id, user_id, role) values (i.business_id, auth.uid(), i.role) on conflict (business_id, user_id) do nothing;
  update public.business_invitations set status = 'accepted' where id = p_id;
end $$;

create or replace function public.revoke_invitation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.business_invitations set status = 'revoked'
   where id = p_id and status = 'pending' and public.has_business_role(business_id, array['owner']::public.business_role[]);
  if not found then raise exception 'Invitation not found.'; end if;
end $$;

-- grants: workflow functions are callable by signed-in users; each checks its own authorization.
do $$ declare f text; begin
  foreach f in array array[
    'start_application(uuid)','submit_application(uuid)','admin_start_review(uuid)','admin_request_info(uuid,text)',
    'admin_reject_application(uuid,text)','admin_approve_application(uuid)','admin_suspend_business(uuid,text)',
    'admin_reinstate_business(uuid)','admin_transfer_ownership(uuid,uuid,text)','admin_purge_abandoned_drafts(integer)',
    'invite_staff(uuid,text,public.business_role)','accept_invitation(uuid)','revoke_invitation(uuid)','is_admin()','is_super_admin()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- RLS policies call these for signed-out visitors too; they just return false.
grant execute on function public.is_admin() to anon;
grant execute on function public.is_super_admin() to anon;

-- Admins may also read business data for review/suspension screens.
create policy bm_admin_read on public.business_members for select using (public.is_admin());

-- ───────────────────────── private document storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-documents', 'application-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp','image/heic'];

create policy appdocs_read on storage.objects for select to authenticated using (
  bucket_id = 'application-documents' and (public.is_admin() or exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1] and a.applicant_id = auth.uid())));
create policy appdocs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'application-documents' and exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1]
       and a.applicant_id = auth.uid() and a.status in ('draft','info_required')));
create policy appdocs_delete on storage.objects for delete to authenticated using (
  bucket_id = 'application-documents' and (public.is_admin() or exists (
    select 1 from public.business_applications a where a.id::text = (storage.foldername(name))[1]
       and a.applicant_id = auth.uid() and a.status in ('draft','info_required'))));
