import { useRouter } from "expo-router";
import { createContext, useContext, useEffect, useMemo } from "react";
import { ActivityIndicator, AppState, Pressable, Text, View } from "react-native";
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
  const router = useRouter();
  const ws = q.data?.find((w) => w.business_id === businessId);
  // Membership can be revoked at any time: re-check when the app returns to the foreground and every minute.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") q.reload(); });
    const t = setInterval(q.reload, 60000);
    return () => { sub.remove(); clearInterval(t); };
  }, [q.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = useMemo<Ctx | null>(() => (ws ? { ws, can: (p) => ws.permissions.includes(p), isStaffMode: ws.role === "staff", reload: q.reload } : null), [ws, q.reload]);
  if (q.loading && !q.data) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!value) return (
    <View style={{ flex: 1, padding: 24, justifyContent: "center", backgroundColor: c.ivory }}>
      <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>You don&apos;t have access to this workspace</Text>
      <Text style={{ color: c.stone, marginTop: 8, lineHeight: 20 }}>Your membership may have been removed, or this business isn&apos;t one of yours.</Text>
      <Pressable onPress={() => router.replace("/workspaces")} accessibilityRole="button" style={{ marginTop: 18, minHeight: 48, borderRadius: 6, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.ivory, fontWeight: "600" }}>Go to your workspaces</Text></Pressable>
    </View>);
  if (value.ws.status === "suspended") return (
    <View style={{ flex: 1, padding: 24, justifyContent: "center", backgroundColor: c.ivory }}>
      <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>This business is suspended</Text>
      <Text style={{ color: c.stone, marginTop: 8, lineHeight: 20 }}>The workspace is unavailable until HYGIEIA lifts the suspension.</Text>
      <Pressable onPress={() => router.replace("/workspaces")} accessibilityRole="button" style={{ marginTop: 18, minHeight: 48, borderRadius: 6, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.ivory, fontWeight: "600" }}>Go to your workspaces</Text></Pressable>
    </View>);
  return <WorkspaceCtx.Provider value={value}>{children}</WorkspaceCtx.Provider>;
}
export function useWorkspace(): Ctx {
  const v = useContext(WorkspaceCtx);
  if (!v) throw new Error("useWorkspace outside WorkspaceProvider");
  return v;
}
