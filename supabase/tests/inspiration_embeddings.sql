-- Rolled-back test for OpenCLIP embedding storage, queueing, worker RPCs and search. Paste into the SQL editor; expect "ERROR: RESULTS (N checks, 0 failures)".
-- Vectors here are synthetic unit vectors (rolled back), used only to test ranking/filter/permission logic; model quality is tested separately against real photos.
create or replace function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  if p_uid is null then perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true); execute 'set local role anon';
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
  begin execute p_sql into v; v := coalesce(v, 'ok');
  exception when others then reset role; perform set_config('request.jwt.claims','',true); return 'ERR: ' || sqlerrm; end;
  reset role; perform set_config('request.jwt.claims','',true); return v;
end $f$;
create or replace function pg_temp.v(a float, b float) returns extensions.vector language sql as $$
  select ('[' || a || ',' || b || repeat(',0', 510) || ']')::extensions.vector $$;
do $t$
declare
  O uuid := '00000000-0000-4000-8000-0000000000e0'; S uuid := '00000000-0000-4000-8000-0000000000e1'; X uuid := '00000000-0000-4000-8000-0000000000e2';
  b1 uuid; b2 uuid; cat uuid; cat2 uuid; svc uuid; m1 uuid; m2 uuid; m3 uuid; m4 uuid; m5 uuid; m6 uuid;
  r text; res text[] := '{}'; fails int := 0; s_ text; i int; st text;
begin
  insert into auth.users (id, email, aud, role) values (O,'o@hygieia-test.invalid','authenticated','authenticated'),(S,'s@hygieia-test.invalid','authenticated','authenticated'),(X,'x@hygieia-test.invalid','authenticated','authenticated');
  insert into public.businesses (slug, name, is_published, created_by) values ('t-emb-live','Live Studio', true, O) returning id into b1;
  insert into public.businesses (slug, name, is_published, created_by) values ('t-emb-hidden','Hidden Studio', false, O) returning id into b2;
  insert into public.business_members (business_id, user_id, role) values (b1, O, 'owner'), (b1, S, 'staff');
  insert into public.services (business_id, name, price_minor, duration_minutes) values (b1,'Gel Set',100000,60) returning id into svc;
  select id into cat from public.inspiration_categories where business_id is null and slug = 'nails-gel-nails';
  select id into cat2 from public.inspiration_categories where business_id is null and slug = 'lashes-wispy-lashes';

  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at, staff_user_id, linked_service_id) values (b1,'https://x/1.jpg','Gel one','published',cat,now(),S,svc) returning id into m1;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b1,'https://x/2.jpg','Gel two','published',cat,now()) returning id into m2;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b1,'https://x/3.jpg','Lash three','published',cat2,now()) returning id into m3;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b1,'https://x/4.jpg','Draft four','draft',cat,now()) returning id into m4;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b2,'https://x/5.jpg','Hidden five','published',cat,now()) returning id into m5;
  insert into public.inspiration_media (business_id, image_url, title, status, platform_category_id, rights_confirmed_at) values (b1,'https://x/6.jpg','Archived six','published',cat,now()) returning id into m6;
  update public.inspiration_media set status = 'archived' where id = m6;

  -- queueing
  s_ := case when (select count(*) from public.inspiration_embeddings where media_id in (m1,m2,m3,m4,m5,m6) and status = 'pending') = 6 then 'PASS  every new image is queued automatically' else 'FAIL  queue count' end; res := res || s_;

  -- clients cannot read or call worker functions
  r := pg_temp.run_as(O, $q$select count(*)::text from public.inspiration_embeddings$q$);
  s_ := case when r like 'ERR:%' then 'PASS  business owner cannot read the embeddings table' else 'FAIL  owner read '||r end; res := res || s_;
  r := pg_temp.run_as(null, $q$select count(*)::text from public.inspiration_embeddings$q$);
  s_ := case when r like 'ERR:%' then 'PASS  anon cannot read the embeddings table' else 'FAIL  anon read '||r end; res := res || s_;
  r := pg_temp.run_as(O, $q$select count(*)::text from public.claim_embedding_jobs(5)$q$);
  s_ := case when r like 'ERR:%' then 'PASS  owner cannot claim worker jobs' else 'FAIL  owner claim '||r end; res := res || s_;
  r := pg_temp.run_as(X, $q$select public.complete_embedding_job(gen_random_uuid(),'x','ViT-B-32','laion2b_s34b_b79k',512,'h',(select pg_temp.v(1,0)))::text$q$);
  s_ := case when r like 'ERR:%' then 'PASS  customer cannot write embeddings' else 'FAIL  customer complete '||r end; res := res || s_;
  s_ := case when has_function_privilege('service_role','public.claim_embedding_jobs(integer)','execute') and not has_function_privilege('anon','public.claim_embedding_jobs(integer)','execute') then 'PASS  only service_role may run worker functions' else 'FAIL  grants' end; res := res || s_;

  -- worker flow
  select count(*) into i from public.claim_embedding_jobs(20) c where c.media_id in (m1,m2,m3,m4,m5,m6);
  s_ := case when i = 6 then 'PASS  worker claims queued jobs' else 'FAIL  claimed '||i end; res := res || s_;
  select count(*) into i from public.claim_embedding_jobs(20) c where c.media_id in (m1,m2,m3,m4,m5,m6);
  s_ := case when i = 0 then 'PASS  claimed jobs are not handed out twice' else 'FAIL  double claim '||i end; res := res || s_;

  -- wrong dimension is refused
  begin perform public.complete_embedding_job(m1,'https://x/1.jpg','ViT-B-32','laion2b_s34b_b79k',768,'h1',pg_temp.v(1,0)); res := res || 'FAIL  wrong dim accepted'::text;
  exception when others then res := res || 'PASS  wrong embedding dimension is rejected'::text; end;
  begin perform public.complete_embedding_job(m1,'https://x/1.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h1','[1,2,3]'::extensions.vector); res := res || 'FAIL  short vector accepted'::text;
  exception when others then res := res || 'PASS  wrong-length vector is rejected'::text; end;

  -- store vectors: m1 (1,0), m2 (0.9,0.1), m3 (0,1), m4 draft (1,0), m5 hidden business (1,0), m6 archived (1,0)
  perform public.complete_embedding_job(m1,'https://x/1.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h1',pg_temp.v(1,0));
  perform public.complete_embedding_job(m2,'https://x/2.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h2',pg_temp.v(0.9,0.1));
  perform public.complete_embedding_job(m3,'https://x/3.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h3',pg_temp.v(0,1));
  perform public.complete_embedding_job(m4,'https://x/4.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h4',pg_temp.v(1,0));
  perform public.complete_embedding_job(m5,'https://x/5.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h5',pg_temp.v(1,0));
  perform public.complete_embedding_job(m6,'https://x/6.jpg','ViT-B-32','laion2b_s34b_b79k',512,'h6',pg_temp.v(1,0));
  s_ := case when (select count(*) from public.inspiration_embeddings where media_id in (m1,m2,m3,m4,m5,m6) and status = 'ready') = 6 then 'PASS  completed jobs become ready' else 'FAIL  ready count' end; res := res || s_;

  -- stale job (image changed after claim) must not overwrite
  r := (select public.complete_embedding_job(m2,'https://x/OLD.jpg','ViT-B-32','laion2b_s34b_b79k',512,'stale',pg_temp.v(0,1))::text);
  s_ := case when r = 'false' and (select image_sha256 from public.inspiration_embeddings where media_id = m2) = 'h2' then 'PASS  a stale result for a replaced image is ignored' else 'FAIL  stale write '||r end; res := res || s_;

  -- dedup by hash
  s_ := case when (select public.embedding_by_hash('h1','ViT-B-32','laion2b_s34b_b79k')) is not null and (select public.embedding_by_hash('h1','OTHER','x')) is null then 'PASS  identical image bytes reuse the stored vector (per model and weights)' else 'FAIL  hash lookup' end; res := res || s_;

  -- search: published posts of published businesses only, ranked by cosine similarity
  r := (select string_agg(title, ',' order by similarity desc) from public.search_inspiration_by_embedding(pg_temp.v(1,0)) where title in ('Gel one','Gel two','Lash three','Draft four','Hidden five','Archived six'));
  s_ := case when r = 'Gel one,Gel two,Lash three' then 'PASS  search excludes draft, archived and unpublished-business posts and ranks by similarity' else 'FAIL  search result '||coalesce(r,'null') end; res := res || s_;
  s_ := case when (select similarity from public.search_inspiration_by_embedding(pg_temp.v(1,0)) where title = 'Gel one') > 0.999 then 'PASS  identical vector has cosine similarity 1' else 'FAIL  similarity value' end; res := res || s_;
  s_ := case when (select count(*) from public.search_inspiration_by_embedding(pg_temp.v(1,0), b1)) = 3 and (select count(*) from public.search_inspiration_by_embedding(pg_temp.v(1,0), b2)) = 0 then 'PASS  business filter works and a hidden business returns nothing' else 'FAIL  business filter' end; res := res || s_;
  s_ := case when (select string_agg(title,',') from public.search_inspiration_by_embedding(pg_temp.v(1,0), null, S)) = 'Gel one' then 'PASS  staff filter works' else 'FAIL  staff filter' end; res := res || s_;
  s_ := case when (select string_agg(title,',' order by title) from public.search_inspiration_by_embedding(pg_temp.v(1,0), null, null, 'nails-gel-nails')) = 'Gel one,Gel two' then 'PASS  category filter works' else 'FAIL  category filter' end; res := res || s_;
  s_ := case when (select string_agg(title,',') from public.search_inspiration_by_embedding(pg_temp.v(1,0), null, null, 'lashes')) = 'Lash three' then 'PASS  parent category filter includes children' else 'FAIL  parent category' end; res := res || s_;
  s_ := case when (select string_agg(title,',') from public.search_inspiration_by_embedding(pg_temp.v(1,0), null, null, null, svc)) = 'Gel one' then 'PASS  service filter works' else 'FAIL  service filter' end; res := res || s_;
  s_ := case when (select count(*) from public.search_inspiration_by_embedding(pg_temp.v(1,0), null, null, null, null, null, 30, 'OTHER', 'x')) = 0 then 'PASS  vectors from a different model are never compared' else 'FAIL  model mismatch' end; res := res || s_;

  -- anon and customers can search but see no private content
  r := pg_temp.run_as(null, $q$select count(*)::text from public.search_inspiration_by_embedding((select ('[1' || repeat(',0', 511) || ']')::extensions.vector)) where title in ('Draft four','Hidden five','Archived six')$q$);
  s_ := case when r = '0' then 'PASS  anon search never returns private posts' else 'FAIL  anon leak '||r end; res := res || s_;
  r := pg_temp.run_as(X, $q$select count(*)::text from public.search_inspiration_by_embedding((select ('[1' || repeat(',0', 511) || ']')::extensions.vector)) where title in ('Draft four','Hidden five','Archived six')$q$);
  s_ := case when r = '0' then 'PASS  customer search never returns private posts' else 'FAIL  customer leak '||r end; res := res || s_;

  -- similar
  s_ := case when (select string_agg(title,',' order by similarity desc) from public.similar_inspiration(m1)) = 'Gel two,Lash three' then 'PASS  similar posts exclude the post itself and private posts' else 'FAIL  similar list' end; res := res || s_;
  s_ := case when (select count(*) from public.similar_inspiration(m4)) = 0 and (select count(*) from public.similar_inspiration(m5)) = 0 then 'PASS  similar search from a draft or hidden post returns nothing' else 'FAIL  similar from private' end; res := res || s_;

  -- unpublishing removes a post from search immediately
  update public.inspiration_media set status = 'draft' where id = m2;
  s_ := case when (select count(*) from public.search_inspiration_by_embedding(pg_temp.v(1,0)) where title = 'Gel two') = 0 then 'PASS  unpublished posts leave search immediately' else 'FAIL  unpublish leak' end; res := res || s_;
  update public.inspiration_media set status = 'published' where id = m2;

  -- changing the image regenerates the embedding
  update public.inspiration_media set image_url = 'https://x/1b.jpg' where id = m1;
  select status into st from public.inspiration_embeddings where media_id = m1;
  s_ := case when st = 'pending' and (select embedding from public.inspiration_embeddings where media_id = m1) is null and (select count(*) from public.search_inspiration_by_embedding(pg_temp.v(1,0)) where title = 'Gel one') = 0 then 'PASS  replacing an image clears the old vector and re-queues it' else 'FAIL  image change '||st end; res := res || s_;
  update public.inspiration_media set title = 'Gel one renamed' where id = m1;
  s_ := case when (select status from public.inspiration_embeddings where media_id = m1) = 'pending' and (select count(*) from public.inspiration_embeddings where media_id = m1) = 1 then 'PASS  metadata edits do not duplicate or reset embeddings, one row per post' else 'FAIL  duplicate' end; res := res || s_;
  update public.inspiration_media set image_url = 'https://x/1.jpg' where id = m1;

  -- retries
  perform public.claim_embedding_jobs(20);
  r := public.fail_embedding_job(m3, 'https://x/3.jpg', 'download failed');
  s_ := case when r = 'pending' and (select attempts from public.inspiration_embeddings where media_id = m3) = 1 and (select next_attempt_at from public.inspiration_embeddings where media_id = m3) > now() then 'PASS  a failure is retried later with backoff' else 'FAIL  retry '||coalesce(r,'null') end; res := res || s_;
  for i in 1..4 loop r := public.fail_embedding_job(m3, 'https://x/3.jpg', 'download failed'); end loop;
  s_ := case when r = 'failed' and (select last_error from public.inspiration_embeddings where media_id = m3) = 'download failed' then 'PASS  after 5 attempts the job is marked failed with the error kept' else 'FAIL  max attempts '||coalesce(r,'null') end; res := res || s_;
  s_ := case when (select count(*) from public.claim_embedding_jobs(20) c where c.media_id = m3) = 0 then 'PASS  failed jobs are not retried forever' else 'FAIL  failed reclaimed' end; res := res || s_;

  -- cascade
  delete from public.inspiration_media where id = m3;
  s_ := case when (select count(*) from public.inspiration_embeddings where media_id = m3) = 0 then 'PASS  deleting a post deletes its embedding' else 'FAIL  cascade' end; res := res || s_;

  select count(*) into fails from unnest(res) as e(line) where e.line like 'FAIL%';
  raise exception E'RESULTS (% checks, % failures)\n%', array_length(res,1), fails, array_to_string(res, E'\n');
end $t$;
