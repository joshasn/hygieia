import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { cancelMyBooking, fetchMyBookings, type MyBooking } from "../../src/lib/data";
import { STATUS_COPY, fetchMyApplications, fetchNotifications, startApplication, type Application } from "../../src/lib/applications";
import { fetchWorkspaces, useAuth, type Workspace } from "../../src/lib/auth";
import { supabase } from "../../src/lib/supabase";
import { c } from "../../src/theme";

const STATUS: Record<string, string> = { requested: "Awaiting confirmation", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show" };

export default function Account() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [spaces, setSpaces] = useState<Workspace[]>([]);
  const [bookings, setBookings] = useState<MyBooking[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [unread, setUnread] = useState(0);

  const load = () => { if (!session) return; fetchWorkspaces(session.user.id).then(setSpaces); fetchMyBookings(session.user.id).then(setBookings); fetchMyApplications(session.user.id).then(setApps); fetchNotifications(session.user.id).then((n) => setUnread(n.filter((x) => !x.read_at).length)); };
  useEffect(() => { if (!session) { setSpaces([]); setBookings([]); setApps([]); setUnread(0); } }, [session]);
  // Refresh every time the tab is shown, so a draft started on another screen appears immediately.
  useFocusEffect(useCallback(() => { if (session) load(); }, [session])); // eslint-disable-line react-hooks/exhaustive-deps

  async function cancel(id: string) {
    const { error } = await cancelMyBooking(id);
    if (error) Alert.alert("Couldn't cancel", "Please try again."); else load();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {loading ? <Text style={{ color: c.stone }}>Loading…</Text> : !session ? (
          <>
            <Eyebrow>Account</Eyebrow>
            <Display size={34}>Sign in to HYGIEIA</Display>
            <Text style={{ color: c.stone, marginVertical: 14, lineHeight: 21 }}>One account for booking and for running your business.</Text>
            <View style={{ gap: 12 }}>
              <Button title="Sign in" onPress={() => router.push("/login")} />
              <Button title="Create account" variant="secondary" onPress={() => router.push("/register")} />
            </View>
          </>
        ) : (
          <>
            <Pressable onPress={() => router.push("/notifications")} style={{ alignSelf: "flex-end" }}><Text style={{ color: c.ink }}>🔔 Notifications{unread > 0 ? ` (${unread})` : ""}</Text></Pressable>
            <Eyebrow>Personal</Eyebrow>
            <Display size={32}>{session.user.user_metadata?.full_name || "Your account"}</Display>
            <Text style={{ color: c.stone, marginTop: 6 }}>{session.user.email}</Text>

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>MY BOOKINGS</Text>
            {bookings.length === 0 ? <Notice>No bookings yet. Find a professional in Discover and send a request.</Notice> : bookings.map((b) => (
              <View key={b.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
                <Text>{b.service?.name ?? "Service"} · {b.business?.name ?? "Business"}</Text>
                <Text style={{ color: c.stone, fontSize: 13, marginTop: 2 }}>{formatManilaDateTime(b.starts_at)}{b.service ? ` · ${formatPHP(b.service.price_minor)}` : ""}</Text>
                <Text style={{ fontSize: 12, marginTop: 4, color: b.status === "confirmed" ? c.sage : c.stone }}>{STATUS[b.status] ?? b.status}</Text>
                {(b.status === "requested" || b.status === "confirmed") && new Date(b.starts_at) > new Date() &&
                  <Pressable onPress={() => cancel(b.id)}><Text style={{ marginTop: 8, textDecorationLine: "underline" }}>Cancel</Text></Pressable>}
              </View>))}

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>BUSINESS ACCOUNT</Text>
            {(() => {
              const open = apps.find((x) => ["draft", "submitted", "under_review", "info_required"].includes(x.status));
              const latest = open ?? apps[0];
              const go = (id: string) => router.push({ pathname: "/application/[id]", params: { id } });
              async function begin(prev?: string) {
                const r = await startApplication(prev);
                if ("error" in r) {
                  if (/already have/i.test(r.error) && session) {
                    const mine = await fetchMyApplications(session.user.id);
                    const openApp = mine.find((x) => ["draft", "submitted", "under_review", "info_required"].includes(x.status));
                    if (openApp) { setApps(mine); router.push({ pathname: openApp.status === "draft" || openApp.status === "info_required" ? "/apply/[id]" : "/application/[id]", params: { id: openApp.id } }); return; }
                  }
                  Alert.alert("Couldn't start an application", r.error.replace(/^.*?:\s*/, ""));
                } else router.push({ pathname: "/apply/[id]", params: { id: r.id } });
              }
              return (
                <View>
                  {!latest && <>
                    <Notice>Run a beauty business? Apply for a business account. Applications are reviewed by our team before you can set up a workspace.</Notice>
                    <Button title="Apply for a Business Account" onPress={() => begin()} />
                  </>}
                  {latest && (
                    <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
                      <Text style={{ fontSize: 15 }}>{latest.business_name || "Business application"}</Text>
                      <Text style={{ fontSize: 12, marginTop: 4, color: latest.status === "approved" ? c.sage : latest.status === "rejected" || latest.status === "suspended" ? c.danger : c.ink }}>{STATUS_COPY[latest.status].label}</Text>
                      <Text style={{ color: c.stone, fontSize: 13, marginTop: 4, lineHeight: 19 }}>{STATUS_COPY[latest.status].message}</Text>
                      <View style={{ marginTop: 12, gap: 8 }}>
                        {latest.status === "draft" && <Button title="Complete Application" onPress={() => router.push({ pathname: "/apply/[id]", params: { id: latest.id } })} />}
                        {latest.status === "info_required" && <Button title="Provide requested information" onPress={() => router.push({ pathname: "/apply/[id]", params: { id: latest.id } })} />}
                        {latest.status === "rejected" && <Button title="Reapply" onPress={() => begin(latest.id)} />}
                        <Button title="View Application Details" variant="secondary" onPress={() => go(latest.id)} />
                      </View>
                    </View>)}
                  {spaces.length > 0 && <>
                    <Text style={{ marginTop: 12, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>SWITCH TO BUSINESS WORKSPACE</Text>
                    {spaces.map((w) => (
                      <Pressable key={w.business.id} onPress={() => router.push({ pathname: "/workspace/[id]", params: { id: w.business.id } })}
                        style={{ padding: 14, borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
                        <Text>{w.business.name}</Text><Text style={{ color: c.stone, textTransform: "capitalize" }}>{w.role} ›</Text>
                      </Pressable>))}
                  </>}
                  {!open && apps.some((x) => x.status === "approved") && <View style={{ marginTop: 6 }}><Button title="Apply for another business" variant="secondary" onPress={() => begin(apps.find((x) => x.status === "approved")?.id)} /></View>}
                  <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>Business access is enforced by the database. Only approved applicants can operate a business.</Text>
                </View>);
            })()}

            <View style={{ height: 28 }} />
            <Button title="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
