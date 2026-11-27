-- Fix: RLS policies on businesses/applications call is_admin(); signed-out visitors (anon) must be able to
-- evaluate it (it simply returns false) or public discovery fails with "permission denied for function".
grant execute on function public.is_admin() to anon;
grant execute on function public.is_super_admin() to anon;
