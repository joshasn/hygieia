-- Demo seed: one sample business per vertical (food, shopping, services), owned by an existing account.
-- Run AFTER migration 20261207000001_universal_verticals.sql. Idempotent (skips businesses whose slug exists).
-- Replace OWNER_EMAIL below before running. Fictional businesses; remove with: delete from businesses where slug like 'demo-%';
do $$
declare
  owner_email text := 'OWNER_EMAIL';
  uid uuid; b uuid; col uuid;
begin
  select id into uid from auth.users where lower(email) = lower(owner_email);
  if uid is null then raise exception 'No auth user with email %', owner_email; end if;

  -- ── Food & Drink ──
  if not exists (select 1 from businesses where slug = 'demo-casa-luna-cafe') then
    insert into businesses (slug, name, description, phone, email, region, province, city_municipality, street_address, vertical, is_published, created_by)
    values ('demo-casa-luna-cafe', 'Casa Luna Café', 'Neighbourhood café serving specialty coffee, pastries and light lunches, made fresh each morning.', '+63 918 222 3344', 'orders@casaluna.example', 'CAR', 'Benguet', 'Baguio City', '45 Session Rd', 'food', true, uid)
    returning id into b;
    insert into business_members (business_id, user_id, role) values (b, uid, 'owner');
    insert into menu_items (business_id, name, description, price_minor, prep_minutes, sort_order) values
      (b, 'Spanish latte', 'Double espresso with sweetened milk.', 16500, 5, 1),
      (b, 'Ube cheese pandesal (6 pcs)', 'Baked every morning.', 12000, 10, 2),
      (b, 'Chicken pesto panini', 'Grilled chicken, basil pesto, mozzarella.', 24500, 15, 3);
    insert into business_hours (business_id, weekday, opens, closes, is_closed) select b, d, '07:00'::time, '20:00'::time, false from generate_series(0,6) d;
  end if;

  -- ── Shopping ──
  if not exists (select 1 from businesses where slug = 'demo-petal-and-stem') then
    insert into businesses (slug, name, description, phone, email, region, province, city_municipality, street_address, vertical, is_published, created_by)
    values ('demo-petal-and-stem', 'Petal & Stem Florist', 'Locally sourced bouquets and arrangements for everyday moments, with same-day pickup.', '+63 919 555 0101', 'shop@petalstem.example', 'NCR', 'Metro Manila', 'Quezon City', '8 Maginhawa St', 'shopping', true, uid)
    returning id into b;
    insert into business_members (business_id, user_id, role) values (b, uid, 'owner');
    insert into product_collections (business_id, name, sort_order) values (b, 'Bouquets', 1) returning id into col;
    insert into products (business_id, collection_id, name, description, price_minor, quantity) values
      (b, col, 'Seasonal bouquet', 'A mix of the freshest blooms this week.', 95000, 12),
      (b, col, 'Single-stem rose', 'Long-stem, wrapped.', 9000, 60);
    insert into products (business_id, name, description, price_minor, quantity) values
      (b, 'Potted succulent', 'In a hand-glazed ceramic pot.', 22000, 25);
    insert into business_hours (business_id, weekday, opens, closes, is_closed) select b, d, '09:00'::time, '19:00'::time, false from generate_series(0,6) d;
  end if;

  -- ── Services ──
  if not exists (select 1 from businesses where slug = 'demo-brighthome-cleaning') then
    insert into businesses (slug, name, description, phone, email, region, province, city_municipality, street_address, vertical, is_published, created_by)
    values ('demo-brighthome-cleaning', 'BrightHome Cleaning', 'Reliable home and condo cleaning with trained, background-checked staff and eco-friendly supplies.', '+63 920 777 8899', 'book@brighthome.example', 'NCR', 'Metro Manila', 'Quezon City', '27 Katipunan Ave', 'services', true, uid)
    returning id into b;
    insert into business_members (business_id, user_id, role) values (b, uid, 'owner');
    insert into services (business_id, name, description, price_minor, duration_minutes, pricing_mode) values
      (b, 'Standard home cleaning', 'Up to 60 sqm, all rooms.', 180000, 180, 'fixed'),
      (b, 'Deep cleaning', 'Includes appliances, grout and windows.', 350000, 300, 'fixed'),
      (b, 'Post-renovation cleanup', 'Pricing depends on site size and condition.', 0, 480, 'quote');
    insert into business_hours (business_id, weekday, opens, closes, is_closed) select b, d, case when d = 0 then null else '08:00'::time end, case when d = 0 then null else '17:00'::time end, d = 0 from generate_series(0,6) d;
  end if;
end $$;
