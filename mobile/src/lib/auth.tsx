import { createContext, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

type Ctx = { session: Session | null; loading: boolean };
const AuthCtx = createContext<Ctx>({ session: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);
  return <AuthCtx.Provider value={{ session, loading }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

export type Workspace = { role: string; business: { id: string; name: string; slug: string } };

/** Business workspaces for the signed-in user; RLS guarantees only their own memberships come back. */
export async function fetchWorkspaces(userId: string): Promise<Workspace[]> {
  const { data } = await supabase.from("business_members").select("role, business:businesses(id, name, slug)").eq("user_id", userId);
  return ((data ?? []) as any[]).filter((m) => m.business).map((m) => ({ role: m.role, business: m.business }));
}
