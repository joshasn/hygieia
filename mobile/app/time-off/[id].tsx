import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/biz";
import { formatManilaDateTime } from "../../src/config/locale";
import { fetchTimeOff, reviewTimeOff } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

export default function TimeOffReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAsync(() => fetchTimeOff(String(id)), [id]);
  const range = (a: string, b: string) => `${formatManilaDateTime(a).split(",").slice(0, 2).join(",")} to ${formatManilaDateTime(new Date(new Date(b).getTime() - 1000).toISOString()).split(",").slice(0, 2).join(",")}`;

  async function decide(rid: string, approve: boolean) {
    const r = await reviewTimeOff(rid, approve);
    if (r.error) Alert.alert("Couldn't update", r.error.message.replace(/^.*?:\s*/, ""));
    else if (approve && (r.data as any)?.conflicting_appointments > 0) Alert.alert("Approved", `${(r.data as any).conflicting_appointments} existing booking(s) overlap this time off. Reassign or cancel them from Bookings.`);
    q.reload();
  }
  const pending = (q.data ?? []).filter((r) => r.status === "pending");
  const done = (q.data ?? []).filter((r) => r.status !== "pending");
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Stack.Screen options={{ title: "Time off" }} />
      <Eyebrow>Team</Eyebrow>
      <Display size={28}>Time-off requests</Display>
      <Text style={{ color: c.stone, marginVertical: 10 }}>Approved time off immediately removes that person&apos;s bookable slots.</Text>
      {q.loading && !q.data ? <ActivityIndicator /> : pending.length === 0 ? <Notice>No requests waiting.</Notice> : pending.map((r) => (
        <View key={r.id} style={{ borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
          <Text style={{ fontSize: 16 }}>{r.staff?.display_name ?? "Employee"}</Text>
          <Text style={{ color: c.stone, marginTop: 2 }}>{range(r.starts_at, r.ends_at)}</Text>
          {r.reason ? <Text style={{ marginTop: 4 }}>“{r.reason}”</Text> : null}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}><Button title="Approve" onPress={() => decide(r.id, true)} /><Button title="Reject" variant="secondary" onPress={() => decide(r.id, false)} /></View>
        </View>))}
      {done.length > 0 && <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>RECENT</Text>}
      {done.map((r) => <Text key={r.id} style={{ paddingVertical: 4, color: c.stone }}>{r.staff?.display_name} · {range(r.starts_at, r.ends_at)} · {r.status}</Text>)}
    </ScrollView>
  );
}
