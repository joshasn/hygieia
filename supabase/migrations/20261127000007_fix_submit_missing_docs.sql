-- Fix: text[] || unknown-literal raised "malformed array literal" when an authorized representative
-- was missing both standard documents and proof of authority. Use array_append with an explicit text cast.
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

grant execute on function public.submit_application(uuid) to authenticated;
