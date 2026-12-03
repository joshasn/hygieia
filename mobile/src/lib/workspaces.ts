import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { useAuth } from "./auth";
import { fetchMyApplications, type AppStatus, type Application } from "./applications";
import type { WorkspaceInfo } from "./data";
import { supabase } from "./supabase";

export type WorkspaceItem = WorkspaceInfo & { logo_url: string | null };

/**
 * The signed-in person's workspaces and business applications, straight from the database.
 * `my_workspaces()` is a SECURITY DEFINER function keyed to auth.uid(), so only real memberships come back;
 * nothing here is read from local storage. Re-fetches when the app returns to the foreground.
 */
export function useWorkspaces() {
  const { session, loading: authLoading } = useAuth();
  const uid = session?.user.id;
  const [spaces, setSpaces] = useState<WorkspaceItem[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!uid) { setSpaces([]); setApps([]); setLoading(false); return; }
    setLoading(true); setError(undefined);
    try {
      const ws = await supabase.rpc("my_workspaces");
      if (ws.error) throw ws.error;
      const rows = (ws.data ?? []) as WorkspaceInfo[];
      const logos = rows.length ? await supabase.from("businesses").select("id, logo_url").in("id", rows.map((r) => r.business_id)) : { data: [] as { id: string; logo_url: string | null }[] };
      const byId = new Map(((logos.data ?? []) as { id: string; logo_url: string | null }[]).map((l) => [l.id, l.logo_url]));
      setSpaces(rows.map((r) => ({ ...r, logo_url: byId.get(r.business_id) ?? null })));
      setApps(await fetchMyApplications(uid));
    } catch {
      setError("We couldn't load your workspaces. Check your connection and try again.");
    } finally { setLoading(false); }
  }, [uid]);

  useEffect(() => { if (!authLoading) load(); }, [authLoading, load]);
  useEffect(() => { const s = AppState.addEventListener("change", (st) => { if (st === "active") load(); }); return () => s.remove(); }, [load]);
  return { session, authLoading, spaces, apps, loading: loading || authLoading, error, reload: load };
}

export const ROLE_LABEL: Record<string, string> = { owner: "Owner", manager: "Manager", staff: "Employee" };
export const APP_TONE: Record<AppStatus, "neutral" | "info" | "warning" | "success" | "danger"> = {
  draft: "neutral", submitted: "info", under_review: "info", info_required: "warning", approved: "success", rejected: "danger", suspended: "danger",
};
/** Application still in progress (cannot enter Business Mode). */
export const OPEN_APP: AppStatus[] = ["draft", "submitted", "under_review", "info_required"];
