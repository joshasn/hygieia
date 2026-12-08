import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Bell, ChevronRight, LayoutGrid } from "lucide-react-native";
import { WorkspaceSelector } from "../../src/components/WorkspaceSelector";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { acceptInvitation, fetchFavoriteBusinesses, fetchMyInvitations, fetchMyWorkspaces, type MyInvitation, type WorkspaceInfo } from "../../src/lib/data";
import { STATUS_COPY, fetchMyApplications, fetchNotifications, startApplication, type Application } from "../../src/lib/applications";
import { useAuth } from "../../src/lib/auth";
import { supabase } from "../../src/lib/supabase";
import { c } from "../../src/theme";


export default function Account() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [spaces, setSpaces] = useState<WorkspaceInfo[]>([]);
  const [favorites, setFavorites] = useState<Awaited<ReturnType<typeof fetchFavoriteBusinesses>>>([]);
  const [invites, setInvites] = useState<MyInvitation[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [unread, setUnread] = useState(0);

  const load = () => { if (!session) return; fetchMyWorkspaces().then(setSpaces); fetchMyInvitations().then(setInvites); fetchFavoriteBusinesses(session.user.id).then(setFavorites); fetchMyApplications(session.user.id).then(setApps); fetchNotifications(session.user.id).then((n) => setUnread(n.filter((x) => !x.read_at).length)); };
  useEffect(() => { if (!session) { setSpaces([]); setFavorites([]); setApps([]); setInvites([]); setUnread(0); } }, [session]);
  // Refresh every time the tab is shown, so a draft started on another screen appears immediately.
  useFocusEffect(useCallback(() => { if (session) load(); }, [session])); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {loading ? <Text style={{ color: c.stone }}>Loading…</Text> : !session ? (
          <>
            <Eyebrow>Account</Eyebrow>
            <Display size={34}>Sign in to UNIFAI</Display>
            <Text style={{ color: c.stone, marginVertical: 14, lineHeight: 21 }}>One account for ordering, booking and running your business.</Text>
            <View style={{ gap: 12 }}>
              <Button title="Sign in" onPress={() => router.push("/login")} />
              <Button title="Create account" variant="secondary" onPress={() => router.push("/register")} />
            </View>
          </>
        ) : (
          <>
            <Pressable onPress={() => router.push("/notifications")} style={{ alignSelf: "flex-end" }}><View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Bell size={16} color={c.ink} strokeWidth={1.75} /><Text style={{ color: c.ink }}>Notifications{unread > 0 ? ` (${unread})` : ""}</Text></View></Pressable>
            <View style={{ marginTop: 10, marginBottom: 14 }}><WorkspaceSelector label="Customer Mode" caption="Switch workspace" /></View>
            <Eyebrow>Personal</Eyebrow>
            <Display size={32}>{session.user.user_metadata?.full_name || "Your account"}</Display>
            <Text style={{ color: c.stone, marginTop: 6 }}>{session.user.email}</Text>

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>FAVORITES</Text>
            {favorites.length === 0 ? <Notice>Businesses you save will appear here.</Notice> : favorites.map((f) => (
              <Pressable key={f.id} onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: f.slug } })} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
                <Text>{f.name}</Text><Text style={{ color: c.stone }}>{f.city_municipality ?? ""} ›</Text></Pressable>))}

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>PROFILE & SETTINGS</Text>
            {([
              ["My Style", "Your favorite looks, colors and services", () => router.push("/my-style")],
              ["Personal information", session.user.email ?? "", () => Alert.alert("Personal information", `Name: ${session.user.user_metadata?.full_name || "—"}\nEmail: ${session.user.email}\n\nEditing your profile details is coming soon.`)],
              ["Saved payment methods", "Available once online payments launch", () => Alert.alert("Saved payment methods", "Cards, GCash and Maya will be saved here after online payments are available. Nothing is stored yet.")],
              ["Notification settings", unread > 0 ? `${unread} unread` : "View your notifications", () => router.push("/notifications")],
              ["Security & privacy", "Change your password", () => router.push("/forgot-password")],
              ["Help & support", "Get help with HYGIEIA", () => Alert.alert("Help & support", "A support contact will be published here when HYGIEIA launches.")],
            ] as [string, string, () => void][]).map(([t, sub, fn]) => (
              <Pressable key={t} onPress={fn} style={{ padding: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flex: 1 }}><Text>{t}</Text><Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{sub}</Text></View><Text style={{ color: c.stone }}>›</Text></Pressable>))}

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>WORKSPACES</Text>
            {(() => {
              const open = apps.find((x) => ["draft", "submitted", "under_review", "info_required"].includes(x.status));
              const sub = spaces.length > 0 ? `${spaces.length} business${spaces.length > 1 ? "es" : ""} · Customer Mode` : open ? `Application: ${STATUS_COPY[open.status].label}` : "Customer Mode · Apply for a business account";
              return (
                <View>
                  <Pressable onPress={() => router.push({ pathname: "/workspaces", params: { active: "customer" } })} accessibilityRole="button" accessibilityLabel="Your workspaces"
                    style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, padding: 14, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: pressed ? c.sand : c.paper })}>
                    <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><LayoutGrid size={18} color={c.ink} strokeWidth={1.75} /></View>
                    <View style={{ flex: 1 }}><Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>Your Workspaces</Text><Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{sub}</Text></View>
                    <ChevronRight size={16} color={c.stone} strokeWidth={1.75} />
                  </Pressable>
                  {invites.length > 0 && <>
                    <Text style={{ marginTop: 16, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>INVITATIONS</Text>
                    {invites.map((i) => (
                      <View key={i.id} style={{ borderWidth: 1, borderColor: c.clay, backgroundColor: c.paper, padding: 14, marginBottom: 8, borderRadius: 8 }}>
                        <Text>{i.business_name}</Text><Text style={{ fontSize: 12, color: c.stone, textTransform: "capitalize" }}>Join as {i.role}</Text>
                        <View style={{ marginTop: 10 }}><Button title="Accept invitation" onPress={async () => { const r = await acceptInvitation(i.id); if (r.error) Alert.alert("Couldn't join", r.error.message.replace(/^.*?:\s*/, "")); else { load(); router.push({ pathname: "/w/[id]", params: { id: r.data as string } }); } }} /></View>
                      </View>))}
                  </>}
                </View>);
            })()}

            <View style={{ height: 28 }} />
            <Button title="Log out" variant="secondary" onPress={() => supabase.auth.signOut()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
