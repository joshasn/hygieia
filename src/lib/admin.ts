import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

/**
 * Server-side admin gate. The database is the source of truth (is_admin() reads admin_users);
 * every admin RPC re-checks it, so this is defence in depth, not the only barrier.
 */
export async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) redirect("/admin/login?denied=1");
  const { data: isSuper } = await supabase.rpc("is_super_admin");
  return { supabase, user, isSuper: !!isSuper };
}
