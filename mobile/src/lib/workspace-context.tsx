import { createContext, useContext, useMemo } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { fetchMyWorkspaces, type WorkspaceInfo } from "./data";
import { useAsync } from "./hooks";
import { c } from "../theme";

type Ctx = { ws: WorkspaceInfo; can: (perm: string) => boolean; isStaffMode: boolean; reload: () => void };
const WorkspaceCtx = createContext<Ctx | null>(null);

/**
 * The active workspace and what this person may do there. Used to pick the right experience (owner/manager vs staff)
 * and to hide controls. It is presentation only — the database re-checks every action with the same permissions.
 */
export function WorkspaceProvider({ businessId, children }: { businessId: string; children: React.ReactNode }) {
  const q = useAsync(fetchMyWorkspaces, [businessId]);
  const ws = q.data?.find((w) => w.business_id === businessId);
  const value = useMemo<Ctx | null>(() => (ws ? { ws, can: (p) => ws.permissions.includes(p), isStaffMode: ws.role === "staff", reload: q.reload } : null), [ws, q.reload]);
  if (q.loading && !q.data) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!value) return <View style={{ padding: 24 }}><Text style={{ color: c.ink }}>You don&apos;t have access to this workspace.</Text></View>;
  return <WorkspaceCtx.Provider value={value}>{children}</WorkspaceCtx.Provider>;
}
export function useWorkspace(): Ctx {
  const v = useContext(WorkspaceCtx);
  if (!v) throw new Error("useWorkspace outside WorkspaceProvider");
  return v;
}
