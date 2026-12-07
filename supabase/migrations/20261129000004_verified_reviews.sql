-- Verified reviews (Phase 4). A review can only be written by the customer of a COMPLETED appointment, once per appointment.
-- Before this, the reviews_insert policy let any signed-in user review any published business, so ratings could be unverified.
-- Direct inserts are removed; submit_review is the only way in. Editing or deleting your own review is unchanged.
drop policy if exists reviews_insert on public.reviews;
revoke insert on public.reviews from anon, authenticated;

create or replace function public.submit_review(p_appointment uuid, p_rating integer, p_body text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.appointments; v_id uuid; v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if uid is null then raise exception 'Sign in to leave a review.'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
  if v_body is not null and length(v_body) > 1000 then raise exception 'Keep your review under 1000 characters.'; end if;
  select * into a from public.appointments where id = p_appointment;
  if not found or a.customer_user_id <> uid then raise exception 'You can only review your own appointments.'; end if;
  if a.status <> 'completed' then raise exception 'You can review an appointment once it is completed.'; end if;
  if public.is_business_member(a.business_id) then raise exception 'You can''t review your own business.'; end if;
  if exists (select 1 from public.reviews r where r.appointment_id = a.id) then raise exception 'You have already reviewed this appointment.'; end if;
  insert into public.reviews (business_id, user_id, appointment_id, rating, body) values (a.business_id, uid, a.id, p_rating, v_body) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_review(uuid,integer,text) from public, anon;
grant execute on function public.submit_review(uuid,integer,text) to authenticated;
