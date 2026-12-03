-- Rolled-back test for staff submissions and the approval workflow. Expect "ERROR: RESULTS (N checks, 0 failures)".
-- (The editor warns about "destructive operations": the test only deletes its own rows, and everything is rolled back.)
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  if p_uid is null then perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true); execute 'set local role anon';
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
  begin execute p_sql into v; v := coalesce(v, 'ok');
  exception when others then reset role; perform set_config('request.jwt.claims','',true); return 'ERR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims','',true); return v;
end $f$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000c1'; M uuid := '00000000-0000-4000-8000-0000000000c2'; M2 uuid := '00000000-0000-4000-8000-0000000000c3';
  S uuid := '00000000-0000-4000-8000-0000000000c4'; S2 uuid := '00000000-0000-4000-8000-0000000000c5'; O2 uuid := '00000000-0000-4000-8000-0000000000c6'; C uuid := '00000000-0000-4000-8000-0000000000c7';
  b uuid; b2 uuid; cat uuid; p uuid; p2 uuid; bd uuid; r text; res text[] := '{}'; fails int := 0; t_ text;
begin
  insert into auth.users (id, email, aud, role) select x, x::text||'@hygieia-test.invalid','authenticated','authenticated' from unnest(array[O,M,M2,S,S2,O2,C]) x;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-ap1','Approval One', true, O) returning id into b;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-ap2','Approval Two', true, O2) returning id into b2;
  insert into public.business_members (business_id, user_id, role, permissions) values (b,O,'owner','{}'),(b,M,'manager','{manage_portfolio}'),(b,M2,'manager','{}'),(b,S,'staff','{}'),(b,S2,'staff','{}'),(b2,O2,'owner','{}');
  select id into cat from public.inspiration_categories where business_id is null and slug = 'lashes-wispy-lashes';

  r := pg_temp.run_as(S, format($q$insert into public.inspiration_media (business_id, image_url, staff_user_id) values (%L,'https://x/s1.jpg',%L) returning id::text$q$, b, S));
  t_ := case when r !~ '^ERR' then 'PASS  staff can add their own work as a draft' else 'FAIL  staff add '||r end; res := res || t_;
  p := r::uuid;
  r := pg_temp.run_as(S, format($q$insert into public.inspiration_media (business_id, image_url, staff_user_id) values (%L,'https://x/s2.jpg',%L) returning id::text$q$, b, S2));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot add work in someone else''s name' else 'FAIL  impersonate' end; res := res || t_;
  r := pg_temp.run_as(S, format($q$insert into public.inspiration_media (business_id, image_url, staff_user_id, status) values (%L,'https://x/s3.jpg',%L,'published') returning id::text$q$, b, S));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot create already-published work' else 'FAIL  staff publish on insert' end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with i as (insert into public.inspiration_media (business_id, image_url, staff_user_id, is_published) values (%L,'https://x/s4.jpg',%L,true) returning status, is_published) select status||is_published::text from i$q$, b, S));
  t_ := case when r = 'draftfalse' then 'PASS  a legacy is_published=true insert by staff stays an unpublished draft' else 'FAIL  legacy publish '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$insert into public.inspiration_media (business_id, image_url, staff_user_id) values (%L,'https://x/s5.jpg',%L) returning id::text$q$, b2, S));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot add work to a business they do not belong to' else 'FAIL  foreign business add' end; res := res || t_;

  r := pg_temp.run_as(S, format($q$select public.submit_post(%L)::text$q$, p));
  t_ := case when r ~ 'Add a title' then 'PASS  cannot submit without a title' else 'FAIL  submit no title '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set title='Wispy set', platform_category_id=%L, rights_confirmed_at=now() where id=%L returning 1) select count(*)::text from u$q$, cat, p));
  t_ := case when r = '1' then 'PASS  staff can edit their own draft' else 'FAIL  staff edit '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set status='published' where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot publish their own work' else 'FAIL  staff self-publish '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set is_published=true where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot self-publish via is_published' else 'FAIL  staff legacy self-publish '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$select public.submit_post(%L)::text$q$, p));
  t_ := case when r !~ '^ERR' then 'PASS  staff can submit complete work for approval' else 'FAIL  submit '||r end; res := res || t_;
  r := (select count(*)::text from public.notifications where type = 'portfolio_submitted' and business_id = b and user_id in (O, M));
  t_ := case when r = '2' then 'PASS  owner and approver are notified of the submission' else 'FAIL  notify approvers '||r end; res := res || t_;
  r := (select count(*)::text from public.notifications where type = 'portfolio_submitted' and user_id in (M2, S, S2));
  t_ := case when r = '0' then 'PASS  non-approvers and the submitter are not notified' else 'FAIL  over-notified '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set title='Sneaky edit' where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r ~ 'Withdraw' then 'PASS  cannot edit while pending review' else 'FAIL  edit pending '||r end; res := res || t_;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  t_ := case when r = '0' then 'PASS  pending work is not public' else 'FAIL  pending public '||r end; res := res || t_;

  r := pg_temp.run_as(S2, $q$select count(*)::text from public.inspiration_media where business_id is not null and status <> 'published'$q$);
  t_ := case when r = '0' then 'PASS  other staff cannot see this submission' else 'FAIL  peer sees '||r end; res := res || t_;
  r := pg_temp.run_as(M2, $q$select count(*)::text from public.inspiration_media where status = 'pending_review'$q$);
  t_ := case when r = '0' then 'PASS  a manager without portfolio permission cannot see submissions' else 'FAIL  M2 sees '||r end; res := res || t_;
  r := pg_temp.run_as(M, $q$select count(*)::text from public.inspiration_media where status = 'pending_review'$q$);
  t_ := case when r = '1' then 'PASS  an approver sees the submission' else 'FAIL  approver '||r end; res := res || t_;
  r := pg_temp.run_as(C, $q$select count(*)::text from public.inspiration_media where status = 'pending_review'$q$);
  t_ := case when r = '0' then 'PASS  customers cannot see submissions' else 'FAIL  customer sees '||r end; res := res || t_;

  r := pg_temp.run_as(S, format($q$select public.review_post(%L,'approve')::text$q$, p));
  t_ := case when r ~ 'forbidden' then 'PASS  staff cannot approve' else 'FAIL  staff approve '||r end; res := res || t_;
  r := pg_temp.run_as(M2, format($q$select public.review_post(%L,'approve')::text$q$, p));
  t_ := case when r ~ 'forbidden' then 'PASS  a manager without portfolio permission cannot approve' else 'FAIL  M2 approve '||r end; res := res || t_;
  r := pg_temp.run_as(O2, format($q$select public.review_post(%L,'approve')::text$q$, p));
  t_ := case when r ~ 'forbidden' then 'PASS  another business owner cannot approve' else 'FAIL  O2 approve '||r end; res := res || t_;
  r := pg_temp.run_as(M, format($q$select public.review_post(%L,'reject')::text$q$, p));
  t_ := case when r ~ 'Add a note' then 'PASS  rejecting needs a note' else 'FAIL  reject no note '||r end; res := res || t_;
  r := pg_temp.run_as(M, format($q$select public.review_post(%L,'request_changes','Please add a closer photo')::text$q$, p));
  t_ := case when r !~ '^ERR' then 'PASS  approver can request changes with a note' else 'FAIL  request changes '||r end; res := res || t_;
  r := (select count(*)::text from public.notifications where user_id = S and type = 'portfolio_changes_requested' and body like '%closer photo%');
  t_ := case when r = '1' then 'PASS  staff member is notified with the reviewer''s note' else 'FAIL  notify staff '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set description='Closer photo added' where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r = '1' then 'PASS  staff can edit after changes are requested' else 'FAIL  edit after changes '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$select public.submit_post(%L,'Added a closer photo')::text$q$, p));
  t_ := case when r !~ '^ERR' then 'PASS  staff can resubmit' else 'FAIL  resubmit '||r end; res := res || t_;
  r := pg_temp.run_as(M, format($q$select public.review_post(%L,'approve')::text$q$, p));
  t_ := case when r !~ '^ERR' then 'PASS  approver approves and publishes' else 'FAIL  approve '||r end; res := res || t_;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  t_ := case when r = '1' then 'PASS  approved work is public' else 'FAIL  approved not public '||r end; res := res || t_;
  r := (select count(*)::text from public.notifications where user_id = S and type = 'portfolio_approved');
  t_ := case when r = '1' then 'PASS  staff member is notified of approval' else 'FAIL  approval notify '||r end; res := res || t_;
  r := pg_temp.run_as(M, format($q$select public.review_post(%L,'approve')::text$q$, p));
  t_ := case when r ~ 'already been handled' then 'PASS  a submission cannot be reviewed twice' else 'FAIL  double review '||r end; res := res || t_;

  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set title='Changed after publish' where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r ~ 'Published or closed' then 'PASS  staff cannot edit approved work' else 'FAIL  edit published '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with d as (delete from public.inspiration_media where id=%L returning 1) select count(*)::text from d$q$, p));
  t_ := case when r = '0' then 'PASS  staff cannot delete published work' else 'FAIL  delete published '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$with u as (update public.inspiration_media set status='archived' where id=%L returning 1) select count(*)::text from u$q$, p));
  t_ := case when r ~ '^ERR' then 'PASS  staff cannot archive approved work' else 'FAIL  archive '||r end; res := res || t_;

  r := (select string_agg(action, ',' order by created_at, id) from public.inspiration_reviews where post_id = p);
  t_ := case when r = 'submitted,changes_requested,submitted,approved' then 'PASS  approval history is recorded in order' else 'FAIL  history '||coalesce(r,'none') end; res := res || t_;
  r := (select count(*)::text from public.inspiration_reviews where note = 'Please add a closer photo' and actor_user_id = M);
  t_ := case when r = '1' then 'PASS  history records who decided and the note' else 'FAIL  history note '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$select count(*)::text from public.inspiration_reviews where post_id=%L$q$, p));
  t_ := case when r = '4' then 'PASS  staff can read the history of their own work' else 'FAIL  staff history '||r end; res := res || t_;
  r := pg_temp.run_as(S2, $q$select count(*)::text from public.inspiration_reviews$q$);
  t_ := case when r = '0' then 'PASS  other staff cannot read this history' else 'FAIL  peer history '||r end; res := res || t_;
  r := pg_temp.run_as(C, $q$select count(*)::text from public.inspiration_reviews$q$);
  t_ := case when r = '0' then 'PASS  customers cannot read approval history' else 'FAIL  customer history '||r end; res := res || t_;
  r := pg_temp.run_as(C, $q$insert into public.inspiration_reviews (business_id, action) select id, 'approved' from public.businesses limit 1 returning id::text$q$);
  t_ := case when r ~ '^ERR' then 'PASS  history cannot be written directly' else 'FAIL  direct history write' end; res := res || t_;

  insert into public.inspiration_boards (user_id, title) values (C, 'c') returning id into bd;
  insert into public.inspiration_board_items (board_id, post_id) values (bd, p);
  r := pg_temp.run_as(S, format($q$select saves::text from public.my_post_saves(%L) where post_id = %L$q$, b, p));
  t_ := case when r = '1' then 'PASS  staff see saves on their own published work' else 'FAIL  my saves '||r end; res := res || t_;
  r := pg_temp.run_as(S2, format($q$select count(*)::text from public.my_post_saves(%L)$q$, b));
  t_ := case when r = '0' then 'PASS  staff cannot see engagement on others'' work' else 'FAIL  peer saves '||r end; res := res || t_;

  insert into public.inspiration_media (business_id, image_url, staff_user_id) values (b,'https://x/d2.jpg',S) returning id into p2;
  r := pg_temp.run_as(S, format($q$with d as (delete from public.inspiration_media where id=%L returning 1) select count(*)::text from d$q$, p2));
  t_ := case when r = '1' then 'PASS  staff can delete their own unpublished draft' else 'FAIL  delete draft '||r end; res := res || t_;

  delete from public.business_members where business_id = b and user_id = S;
  r := pg_temp.run_as(S, $q$select count(*)::text from public.inspiration_media where status <> 'published'$q$);
  t_ := case when r = '0' then 'PASS  a removed staff member loses access to their drafts' else 'FAIL  removed access '||r end; res := res || t_;
  r := pg_temp.run_as(S, format($q$insert into public.inspiration_media (business_id, image_url, staff_user_id) values (%L,'https://x/late.jpg',%L) returning id::text$q$, b, S));
  t_ := case when r ~ '^ERR' then 'PASS  a removed staff member cannot add work' else 'FAIL  removed add' end; res := res || t_;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.browse_inspiration()$q$);
  t_ := case when r = '1' then 'PASS  previously approved work stays published after the staff member leaves' else 'FAIL  published after removal '||r end; res := res || t_;

  select count(*) into fails from unnest(res) as e(line) where e.line like 'FAIL%';
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), fails, array_to_string(res, E'\n');
end $t$;
