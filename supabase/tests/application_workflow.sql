-- HYGIEIA — end-to-end test of the business application & approval workflow.
-- Runs entirely inside ONE transaction and ALWAYS rolls back (it finishes by raising an exception whose
-- message is the report), so it leaves no data behind. Paste into the Supabase SQL editor and Run.
-- Expected: an "ERROR: RESULTS" message listing PASS/FAIL lines. Any FAIL is a real authorization bug.
--
-- Users are simulated with request.jwt.claims + SET LOCAL ROLE, i.e. the same RLS path real clients use.

create or replace function pg_temp.run_as(p_uid uuid, p_sql text, p_email text default null, p_role text default 'authenticated')
returns text language plpgsql as $f$
declare v text; n bigint;
begin
  perform set_config('hygieia.workflow', 'off', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'email', p_email)::text, true);
  execute format('set local role %I', p_role);
  begin
    if lower(left(ltrim(p_sql), 6)) = 'select' then
      execute p_sql into v;
      v := coalesce(v, 'ok');
    else
      execute p_sql;
      get diagnostics n = row_count;
      v := 'rows=' || n;
    end if;
  exception when others then
    reset role;
    return 'ERR: ' || sqlerrm;
  end;
  reset role;
  return v;
end $f$;

create or replace function pg_temp.line(p_name text, p_ok boolean, p_detail text default '')
returns text language sql as $$ select case when p_ok then 'PASS  ' else 'FAIL  ' end || p_name || case when p_ok then '' else '   <-- ' || p_detail end $$;

do $test$
declare
  C uuid := '00000000-0000-4000-8000-0000000000c1';  -- customer who applies
  D uuid := '00000000-0000-4000-8000-0000000000d1';  -- other customer
  A uuid := '00000000-0000-4000-8000-0000000000a1';  -- administrator
  E uuid := '00000000-0000-4000-8000-0000000000e1';  -- applicant who gets rejected
  F uuid := '00000000-0000-4000-8000-0000000000f1';  -- abandoned draft
  app uuid; biz uuid; bx uuid; eapp uuid; inv uuid; n bigint; r text; v text; res text[] := '{}';
begin
  insert into auth.users (id, email, aud, role) values
    (C,'c@hygieia-test.invalid','authenticated','authenticated'), (D,'d@hygieia-test.invalid','authenticated','authenticated'),
    (A,'a@hygieia-test.invalid','authenticated','authenticated'), (E,'e@hygieia-test.invalid','authenticated','authenticated'),
    (F,'f@hygieia-test.invalid','authenticated','authenticated');
  insert into public.admin_users (user_id, role) values (A, 'admin');
  insert into public.businesses (slug, name, is_published) values ('victim-biz','Victim Biz', true) returning id into bx;

  -- ── Applicant can start ONE application; cannot self-grant anything ──
  r := pg_temp.run_as(C, 'select public.start_application()::text');
  res := res || pg_temp.line('customer can start an application', r !~ '^ERR', r);
  app := r::uuid;
  r := pg_temp.run_as(C, 'select public.start_application()::text');
  res := res || pg_temp.line('second concurrent application is refused', r ~ 'already have', r);
  r := pg_temp.run_as(C, format($q$update public.business_applications set status='approved' where id=%L$q$, app));
  res := res || pg_temp.line('applicant cannot set own status to approved', r ~ 'review workflow', r);
  r := pg_temp.run_as(C, format($q$update public.business_applications set business_id=%L where id=%L$q$, bx, app));
  res := res || pg_temp.line('applicant cannot attach a business to own application', r ~ 'review workflow', r);
  r := pg_temp.run_as(C, $q$insert into public.businesses (slug, name) values ('hack','Hack')$q$);
  res := res || pg_temp.line('customer cannot insert a business directly', r ~ '^ERR', r);
  r := pg_temp.run_as(C, $q$select public.create_business_workspace('Hack','hack')::text$q$);
  res := res || pg_temp.line('open workspace creation is disabled', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$insert into public.business_members (business_id, user_id, role) values (%L, %L, 'owner')$q$, bx, C));
  res := res || pg_temp.line('customer cannot add self as business owner', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$insert into public.services (business_id, name, price_minor, duration_minutes) values (%L,'x',1,30)$q$, bx));
  res := res || pg_temp.line('pending applicant cannot add services', r ~ '^ERR', r);
  r := pg_temp.run_as(C, $q$select public.submit_application((select id from public.business_applications limit 1))::text$q$);
  res := res || pg_temp.line('incomplete application cannot be submitted', r ~ 'complete|Missing', r);

  -- ── Fill in the application; documents are validated ──
  r := pg_temp.run_as(C, format($q$update public.business_applications set
      legal_name='Test C', applicant_email='c@hygieia-test.invalid', applicant_phone='+639171234567', applicant_city='Makati', applicant_province='Metro Manila',
      applicant_role='authorized_representative', business_name='Test Salon', category_slugs=array['hair','nails'], description='A salon', street_address='1 Main St',
      barangay='Poblacion', city_municipality='Makati', province='Metro Manila', region='NCR', business_phone='+63 2 8123 4567', business_type='salon', team_size=3,
      services_offered=array['Cut','Colour'], monthly_appointments_estimate=120,
      operating_hours=(select jsonb_agg(jsonb_build_object('weekday',g,'opens','09:00','closes','18:00','is_closed',g=0)) from generate_series(0,6) g),
      terms_accepted_at=now(), privacy_accepted_at=now(), terms_version='test' where id=%L$q$, app));
  res := res || pg_temp.line('applicant can edit own draft', r = 'rows=1', r);
  r := pg_temp.run_as(C, format($q$select public.submit_application(%L)::text$q$, app));
  res := res || pg_temp.line('submit blocked while required documents are missing', r ~ 'Missing required documents', r);
  r := pg_temp.run_as(C, format($q$insert into public.business_application_documents (application_id, doc_type, file_name, storage_path, mime_type, size_bytes, uploaded_by) values (%L,'government_id','x.exe',%L,'application/x-msdownload',100,%L)$q$, app, app||'/bad.exe', C));
  res := res || pg_temp.line('unsupported document type is rejected', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$insert into public.business_application_documents (application_id, doc_type, file_name, storage_path, mime_type, size_bytes, uploaded_by) values (%L,'government_id','big.pdf',%L,'application/pdf',20000000,%L)$q$, app, app||'/big.pdf', C));
  res := res || pg_temp.line('oversized document (20 MB) is rejected', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$insert into public.business_application_documents (application_id, doc_type, file_name, storage_path, mime_type, size_bytes, uploaded_by)
      select %L, t, t||'.pdf', %L||'/'||t||'.pdf', 'application/pdf', 1000, %L from unnest(array['government_id','dti_or_sec','mayors_permit']) t$q$, app, app, C));
  res := res || pg_temp.line('valid documents can be recorded', r = 'rows=3', r);
  r := pg_temp.run_as(C, format($q$select public.submit_application(%L)::text$q$, app));
  res := res || pg_temp.line('authorized representative must also provide proof of authority', r ~ 'Proof of authorization', r);
  r := pg_temp.run_as(C, format($q$insert into public.business_application_documents (application_id, doc_type, file_name, storage_path, mime_type, size_bytes, uploaded_by) values (%L,'proof_of_authority','a.pdf',%L,'application/pdf',1000,%L)$q$, app, app||'/proof_of_authority.pdf', C));
  r := pg_temp.run_as(C, format($q$select public.submit_application(%L)::text$q$, app));
  res := res || pg_temp.line('complete application submits', r !~ '^ERR', r);
  select status::text into v from public.business_applications where id = app;
  res := res || pg_temp.line('status is now submitted', v = 'submitted', v);
  res := res || pg_temp.line('applicant notified of submission', exists (select 1 from public.notifications where user_id = C and type = 'application_submitted'));
  r := pg_temp.run_as(C, format($q$update public.business_applications set business_name='Changed' where id=%L$q$, app));
  res := res || pg_temp.line('submitted application is locked from edits', r = 'rows=0', r);

  -- ── Privacy between users ──
  r := pg_temp.run_as(D, format($q$select count(*)::text from public.business_applications where id=%L$q$, app));
  res := res || pg_temp.line('other customers cannot see the application', r = '0', r);
  r := pg_temp.run_as(D, format($q$select count(*)::text from public.business_application_documents where application_id=%L$q$, app));
  res := res || pg_temp.line('other customers cannot see its documents', r = '0', r);
  r := pg_temp.run_as(D, $q$select count(*)::text from public.admin_audit_log$q$);
  res := res || pg_temp.line('customers cannot read the admin audit log', r = '0', r);
  r := pg_temp.run_as(D, format($q$insert into public.admin_users (user_id, role) values (%L,'admin')$q$, D));
  res := res || pg_temp.line('customers cannot make themselves admin', r ~ '^ERR', r);

  -- ── Only admins decide ──
  r := pg_temp.run_as(C, format($q$select public.admin_approve_application(%L)::text$q$, app));
  res := res || pg_temp.line('applicant cannot approve own application', r ~ 'forbidden', r);
  r := pg_temp.run_as(D, format($q$select public.admin_reject_application(%L,'x')::text$q$, app));
  res := res || pg_temp.line('ordinary customer cannot reject', r ~ 'forbidden', r);
  r := pg_temp.run_as(A, format($q$select public.admin_start_review(%L)::text$q$, app));
  res := res || pg_temp.line('admin starts review', r !~ '^ERR', r);
  res := res || pg_temp.line('applicant notified: under review', exists (select 1 from public.notifications where user_id = C and type = 'application_under_review'));
  r := pg_temp.run_as(A, format($q$select public.admin_reject_application(%L,'')::text$q$, app));
  res := res || pg_temp.line('rejection requires a reason', r ~ 'reason', r);
  r := pg_temp.run_as(A, format($q$select public.admin_request_info(%L,'Please upload a clearer permit')::text$q$, app));
  res := res || pg_temp.line('admin can request additional information', r !~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$update public.business_applications set description='Updated description' where id=%L$q$, app));
  res := res || pg_temp.line('applicant can edit while info is required', r = 'rows=1', r);
  r := pg_temp.run_as(C, format($q$select public.submit_application(%L)::text$q$, app));
  res := res || pg_temp.line('applicant can resubmit', r !~ '^ERR', r);
  select count(*) into n from public.business_application_reviews where application_id = app;
  res := res || pg_temp.line('review history is recorded', n >= 4, n::text);

  -- ── Approval creates the business and the owner membership ──
  r := pg_temp.run_as(A, format($q$select public.admin_approve_application(%L)::text$q$, app));
  res := res || pg_temp.line('admin approves', r !~ '^ERR', r);
  biz := r::uuid;
  res := res || pg_temp.line('owner membership created for applicant', exists (select 1 from public.business_members where business_id = biz and user_id = C and role = 'owner'));
  res := res || pg_temp.line('free subscription created', exists (select 1 from public.subscriptions s join public.plans p on p.id = s.plan_id where s.business_id = biz and p.code = 'free'));
  res := res || pg_temp.line('opening hours copied (7 days)', (select count(*) from public.business_hours where business_id = biz) = 7);
  res := res || pg_temp.line('categories linked', (select count(*) from public.business_category_links where business_id = biz) = 2);
  res := res || pg_temp.line('new business starts unpublished', (select not is_published from public.businesses where id = biz));
  res := res || pg_temp.line('applicant notified: approved', exists (select 1 from public.notifications where user_id = C and type = 'application_approved'));
  r := pg_temp.run_as(A, format($q$select public.admin_approve_application(%L)::text$q$, app));
  res := res || pg_temp.line('cannot approve twice', r ~ '^ERR', r);

  -- ── Approved owner can operate; others still cannot ──
  r := pg_temp.run_as(C, format($q$insert into public.services (business_id, name, price_minor, duration_minutes) values (%L,'Haircut',50000,45)$q$, biz));
  res := res || pg_temp.line('approved owner can add services', r = 'rows=1', r);
  r := pg_temp.run_as(C, format($q$update public.businesses set is_published = true where id = %L$q$, biz));
  res := res || pg_temp.line('approved owner can publish', r = 'rows=1', r);
  r := pg_temp.run_as(D, format($q$insert into public.services (business_id, name, price_minor, duration_minutes) values (%L,'Hack',1,30)$q$, biz));
  res := res || pg_temp.line('other customers cannot add services to it', r ~ '^ERR', r);
  r := pg_temp.run_as(D, format($q$update public.businesses set name='Hacked' where id = %L$q$, biz));
  res := res || pg_temp.line('other customers cannot edit it', r = 'rows=0', r);
  r := pg_temp.run_as(D, format($q$select count(*)::text from public.businesses where id = %L$q$, biz));
  res := res || pg_temp.line('published business is visible to customers', r = '1', r);

  -- ── Staff invitations; nobody mints owners ──
  r := pg_temp.run_as(C, format($q$select public.invite_staff(%L,'d@hygieia-test.invalid','staff')::text$q$, biz));
  res := res || pg_temp.line('owner can invite staff', r !~ '^ERR', r);
  inv := r::uuid;
  r := pg_temp.run_as(E, format($q$select public.accept_invitation(%L)::text$q$, inv), 'e@hygieia-test.invalid');
  res := res || pg_temp.line('invitation cannot be accepted by a different email', r ~ 'different email', r);
  r := pg_temp.run_as(D, format($q$select public.accept_invitation(%L)::text$q$, inv), 'd@hygieia-test.invalid');
  res := res || pg_temp.line('invited user can accept', r !~ '^ERR', r);
  res := res || pg_temp.line('staff membership created', exists (select 1 from public.business_members where business_id = biz and user_id = D and role = 'staff'));
  r := pg_temp.run_as(D, format($q$select public.invite_staff(%L,'x@hygieia-test.invalid','staff')::text$q$, biz));
  res := res || pg_temp.line('staff cannot invite others', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$update public.business_members set role='owner' where business_id=%L and user_id=%L$q$, biz, D));
  select role::text into v from public.business_members where business_id = biz and user_id = D;
  res := res || pg_temp.line('owner cannot promote staff to owner', v = 'staff', coalesce(r, '') || ' role=' || coalesce(v, '?'));
  r := pg_temp.run_as(D, format($q$update public.businesses set name='Staff edit' where id=%L$q$, biz));
  res := res || pg_temp.line('staff cannot edit the business profile', r = 'rows=0', r);

  -- ── Admin cannot approve their own application ──
  insert into public.business_applications (applicant_id, status, business_name, submitted_at) values (A, 'submitted', 'Admin Biz', now());
  r := pg_temp.run_as(A, $q$select public.admin_approve_application((select id from public.business_applications where applicant_id = '00000000-0000-4000-8000-0000000000a1' limit 1))::text$q$);
  res := res || pg_temp.line('admin cannot approve their own application', r ~ 'own application', r);

  -- ── Suspension revokes operating rights, reinstatement restores them ──
  r := pg_temp.run_as(A, format($q$select public.admin_suspend_business(%L,'Test suspension')::text$q$, biz));
  res := res || pg_temp.line('admin can suspend a business', r !~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$insert into public.services (business_id, name, price_minor, duration_minutes) values (%L,'During suspension',1,30)$q$, biz));
  res := res || pg_temp.line('suspended owner cannot add services', r ~ '^ERR', r);
  r := pg_temp.run_as(C, format($q$update public.businesses set is_published = true where id=%L$q$, biz));
  res := res || pg_temp.line('suspended owner cannot republish', r = 'rows=0', r);
  r := pg_temp.run_as(null, format($q$select count(*)::text from public.businesses where id=%L$q$, biz), null, 'anon');
  res := res || pg_temp.line('suspended business is hidden from the public', r = '0', r);
  r := pg_temp.run_as(C, format($q$select count(*)::text from public.businesses where id=%L$q$, biz));
  res := res || pg_temp.line('suspended owner can still see their business and why', r = '1', r);
  res := res || pg_temp.line('application status becomes suspended', (select status::text from public.business_applications where id = app) = 'suspended');
  res := res || pg_temp.line('owner notified of suspension', exists (select 1 from public.notifications where user_id = C and type = 'business_suspended'));
  r := pg_temp.run_as(A, format($q$select public.admin_reinstate_business(%L)::text$q$, biz));
  r := pg_temp.run_as(C, format($q$insert into public.services (business_id, name, price_minor, duration_minutes) values (%L,'After reinstatement',1,30)$q$, biz));
  res := res || pg_temp.line('reinstated owner can operate again', r = 'rows=1', r);

  -- ── Rejection and reapplication ──
  insert into public.business_applications (applicant_id, status, business_name, legal_name, business_type, submitted_at)
    values (E, 'submitted', 'E Biz', 'E Person', 'solo_professional', now()) returning id into eapp;
  r := pg_temp.run_as(A, format($q$select public.admin_reject_application(%L,'Documents unreadable')::text$q$, eapp));
  res := res || pg_temp.line('admin can reject with a reason', r !~ '^ERR', r);
  res := res || pg_temp.line('applicant notified: rejected', exists (select 1 from public.notifications where user_id = E and type = 'application_rejected'));
  r := pg_temp.run_as(E, format($q$select public.start_application(%L)::text$q$, eapp));
  res := res || pg_temp.line('rejected applicant can reapply', r !~ '^ERR', r);
  select business_name into v from public.business_applications where applicant_id = E and status = 'draft';
  res := res || pg_temp.line('reapplication is pre-filled from the rejected one', v = 'E Biz', v);
  r := pg_temp.run_as(E, format($q$select public.start_application(%L)::text$q$, eapp));
  res := res || pg_temp.line('cannot open a second application while one is in progress', r ~ 'already have', r);

  -- ── Multiple businesses: an approved owner may apply again ──
  r := pg_temp.run_as(C, format($q$select public.start_application(%L)::text$q$, app));
  res := res || pg_temp.line('approved owner can start an application for another business', r !~ '^ERR', r);

  -- ── Ownership transfer ──
  insert into public.business_applications (applicant_id, status, business_name) values (D, 'approved', 'D approved');
  r := pg_temp.run_as(A, format($q$select public.admin_transfer_ownership(%L,%L,'Sold the salon')::text$q$, biz, D));
  res := res || pg_temp.line('admin can transfer ownership to an approved applicant', r !~ '^ERR', r);
  res := res || pg_temp.line('new owner holds owner role', exists (select 1 from public.business_members where business_id = biz and user_id = D and role = 'owner'));
  res := res || pg_temp.line('previous owner becomes manager', exists (select 1 from public.business_members where business_id = biz and user_id = C and role = 'manager'));
  r := pg_temp.run_as(A, format($q$select public.admin_transfer_ownership(%L,%L,'bad')::text$q$, biz, F));
  res := res || pg_temp.line('ownership cannot go to someone without an approved application', r ~ 'approved business application', r);

  -- ── Notifications and abandoned drafts ──
  r := pg_temp.run_as(C, $q$update public.notifications set title = 'tampered'$q$);
  res := res || pg_temp.line('users cannot rewrite notification text', r ~ '^ERR', r);
  r := pg_temp.run_as(C, $q$update public.notifications set read_at = now()$q$);
  res := res || pg_temp.line('users can mark notifications read', r ~ '^rows=[1-9]', r);
  insert into public.business_applications (applicant_id, status, last_activity_at) values (F, 'draft', now() - interval '40 days');
  r := pg_temp.run_as(A, $q$select count(*)::text from public.admin_purge_abandoned_drafts(30)$q$);
  res := res || pg_temp.line('admin can purge abandoned drafts', r !~ '^ERR' and not exists (select 1 from public.business_applications where applicant_id = F), r);

  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res, 1), (select count(*) from unnest(res) x where x like 'FAIL%'), array_to_string(res, E'\n');
end $test$;
