import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { Notice } from "../src/components/ui";
import { formatManilaDateTime } from "../src/config/locale";
import { fetchNotifications, markNotificationRead } from "../src/lib/applications";
import { useAuth } from "../src/lib/auth";
import { useAsync } from "../src/lib/hooks";
import { c } from "../src/theme";

export default function Notifications() {
  const router = useRouter();
  const { session } = useAuth();
  const q = useAsync(() => (session ? fetchNotifications(session.user.id) : Promise.resolve([])), [session?.user.id]);
  if (q.loading && !q.data) return <ActivityIndicator style={{ marginTop: 80 }} />;
  const items = q.data ?? [];
  return (
    <ScrollView contentContainerStyle={{ padding: 20 }}>
      <Stack.Screen options={{ title: "Notifications" }} />
      {items.length === 0 && <Notice>You&apos;re all caught up.</Notice>}
      {items.map((n) => (
        <Pressable key={n.id} onPress={async () => { if (!n.read_at) await markNotificationRead(n.id); if (n.appointment_id) router.push({ pathname: "/booking/[id]", params: { id: n.appointment_id } }); else if (n.application_id) router.push({ pathname: "/application/[id]", params: { id: n.application_id } }); else q.reload(); }}
          style={{ borderWidth: 1, borderColor: n.read_at ? c.line : c.ink, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontWeight: n.read_at ? "400" : "600" }}>{n.title}</Text>{!n.read_at && <Text style={{ color: c.clay }}>●</Text>}</View>
          {n.body ? <Text style={{ color: c.stone, marginTop: 4, lineHeight: 20 }}>{n.body}</Text> : null}
          <Text style={{ fontSize: 11, color: c.stone, marginTop: 6 }}>{formatManilaDateTime(n.created_at)}</Text>
        </Pressable>))}
    </ScrollView>
  );
}
