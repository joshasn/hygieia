-- Reference data only (categories, proposed plans). No sample businesses are seeded.
-- PROPOSED PHP prices for testing — not final. Change rows, not code.

insert into public.business_categories (slug, name, sort_order) values
  ('nails','Nails',1), ('lashes','Lashes',2), ('hair','Hair',3),
  ('barbers','Barbers',4), ('esthetics','Esthetics',5), ('other','Other beauty services',6)
on conflict (slug) do nothing;

insert into public.plans (code, name, description, price_minor, sort_order) values
  ('free','Free','Get listed and take requests.',0,1),
  ('starter','Starter','Calendar and customers for solo professionals.',49900,2),
  ('professional','Professional','Team tools and AI assistants.',99900,3),
  ('premium','Premium','Full suite for multi-staff salons.',179900,4)
on conflict (code) do nothing;

-- limit_value null + enabled = unlimited
insert into public.plan_features (plan_id, feature_key, enabled, limit_value)
select p.id, f.key, f.enabled, f.lim
from public.plans p
join (values
  ('free','max_staff',true,1), ('free','max_services',true,10), ('free','max_portfolio_items',true,12),
  ('free','calendar',true,null), ('free','customer_management',false,null),
  ('free','ai_receptionist',false,null), ('free','ai_marketing',false,null), ('free','analytics',false,null),
  ('starter','max_staff',true,2), ('starter','max_services',true,30), ('starter','max_portfolio_items',true,60),
  ('starter','calendar',true,null), ('starter','customer_management',true,null),
  ('starter','ai_receptionist',false,null), ('starter','ai_marketing',false,null), ('starter','analytics',false,null),
  ('professional','max_staff',true,8), ('professional','max_services',true,100), ('professional','max_portfolio_items',true,300),
  ('professional','calendar',true,null), ('professional','customer_management',true,null),
  ('professional','ai_receptionist',true,null), ('professional','ai_marketing',true,null), ('professional','analytics',true,null),
  ('premium','max_staff',true,null), ('premium','max_services',true,null), ('premium','max_portfolio_items',true,null),
  ('premium','calendar',true,null), ('premium','customer_management',true,null),
  ('premium','ai_receptionist',true,null), ('premium','ai_marketing',true,null), ('premium','analytics',true,null)
) as f(code,key,enabled,lim) on f.code = p.code
on conflict (plan_id, feature_key) do nothing;
