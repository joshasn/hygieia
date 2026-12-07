-- Ordering + quote support for UNIFAI Food, Shopping and Services.
-- place_order: atomic, prices and totals computed in the database (clients cannot set them), stock decremented.
-- set_order_status: only business members, only valid transitions, restores stock on cancel.
-- business_customer_contacts: names/phones for the customers of orders and quote requests, members only.

create or replace function public.place_order(p_business uuid, p_items jsonb, p_pickup_at timestamptz default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); v_order uuid; v_total integer := 0; v_lines integer := 0;
  it jsonb; v_qty integer; v_kind text; v_id uuid; m public.menu_items; p public.products;
begin
  if v_user is null then raise exception 'Please sign in to place an order.'; end if;
  if not public.is_published_business(p_business) then raise exception 'This business is not accepting orders.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your order is empty.'; end if;
  if jsonb_array_length(p_items) > 40 then raise exception 'Too many items in one order.'; end if;
  if p_pickup_at is not null and p_pickup_at < now() - interval '5 minutes' then raise exception 'Pickup time must be in the future.'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'Note is too long.'; end if;

  insert into public.orders (business_id, customer_id, status, fulfilment, pickup_at, note, total_minor)
  values (p_business, v_user, 'placed', 'pickup', p_pickup_at, nullif(btrim(p_note), ''), 0) returning id into v_order;

  for it in select * from jsonb_array_elements(p_items) loop
    v_kind := it->>'kind'; v_id := (it->>'id')::uuid; v_qty := (it->>'qty')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'Invalid quantity.'; end if;
    if v_kind = 'menu' then
      select * into m from public.menu_items where id = v_id and business_id = p_business and is_available;
      if not found then raise exception 'An item on your order is no longer available.'; end if;
      insert into public.order_items (order_id, menu_item_id, name, unit_price_minor, quantity) values (v_order, m.id, m.name, m.price_minor, v_qty);
      v_total := v_total + m.price_minor * v_qty;
    elsif v_kind = 'product' then
      update public.products set quantity = quantity - v_qty
       where id = v_id and business_id = p_business and is_active and pickup_available and quantity >= v_qty returning * into p;
      if not found then raise exception 'A product on your order is out of stock or unavailable.'; end if;
      insert into public.order_items (order_id, product_id, name, unit_price_minor, quantity) values (v_order, p.id, p.name, p.price_minor, v_qty);
      v_total := v_total + p.price_minor * v_qty;
    else raise exception 'Invalid item.'; end if;
    v_lines := v_lines + 1;
  end loop;

  update public.orders set total_minor = v_total where id = v_order;
  return v_order;
end $$;
revoke all on function public.place_order(uuid, jsonb, timestamptz, text) from public, anon;
grant execute on function public.place_order(uuid, jsonb, timestamptz, text) to authenticated;

create or replace function public.set_order_status(p_order uuid, p_status text)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.is_business_member(o.business_id) then raise exception 'Order not found.'; end if;
  if not ((o.status = 'placed'    and p_status in ('accepted','cancelled'))
       or (o.status = 'accepted'  and p_status in ('preparing','ready','cancelled'))
       or (o.status = 'preparing' and p_status in ('ready','cancelled'))
       or (o.status = 'ready'     and p_status in ('completed','cancelled'))) then
    raise exception 'An order that is % cannot be changed to %.', o.status, p_status;
  end if;
  if p_status = 'cancelled' then   -- give stock back
    update public.products p set quantity = p.quantity + i.quantity
      from public.order_items i where i.order_id = o.id and i.product_id = p.id;
  end if;
  update public.orders set status = p_status where id = o.id;
  return p_status;
end $$;
revoke all on function public.set_order_status(uuid, text) from public, anon;
grant execute on function public.set_order_status(uuid, text) to authenticated;

create or replace function public.business_customer_contacts(p_business uuid)
returns table (customer_id uuid, full_name text, phone text, email text)
language sql stable security definer set search_path = public as $$
  select u.id, p.full_name, p.phone, u.email::text
    from auth.users u left join public.profiles p on p.id = u.id
   where public.has_business_role(p_business, array['owner','manager']::public.business_role[])
     and (exists (select 1 from public.orders o where o.business_id = p_business and o.customer_id = u.id)
       or exists (select 1 from public.quote_requests q where q.business_id = p_business and q.customer_id = u.id));
$$;
revoke all on function public.business_customer_contacts(uuid) from public, anon;
grant execute on function public.business_customer_contacts(uuid) to authenticated;
