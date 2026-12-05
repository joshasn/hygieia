-- AI Studio: server-only helper that returns the private storage paths a generation needs (the customer's reference photo and the parent design for a refinement).
-- Never callable by customers or anonymous users.
create or replace function public.studio_load_inputs(p_id uuid)
returns table (user_id uuid, reference_path text, parent_path text)
language sql stable security definer set search_path = public as $$
  select g.user_id, r.storage_path, p.output_path
    from public.ai_studio_generations g
    left join public.customer_references r on r.id = g.reference_id and r.user_id = g.user_id
    left join public.ai_studio_generations p on p.id = g.parent_generation_id and p.user_id = g.user_id and p.status = 'completed'
   where g.id = p_id
$$;
revoke all on function public.studio_load_inputs(uuid) from public, anon, authenticated;
grant execute on function public.studio_load_inputs(uuid) to service_role;
