import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Display, Eyebrow, Notice } from "../../../src/components/ui";
import { formatManilaDateTime } from "../../../src/config/locale";
import { fetchBusinessAppointments } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

/** Customers who have booked here (derived from visible bookings). Contact details follow the viewer's permission. */
export default function Customers() {
  const { ws } = useWorkspace();
  const from = new Date(Date.now() - 180 * 86400000).toISOString();
  const to = new Date(Date.now() + 180 * 86400000).toISOString();
  const q = useAsync(() => fetchBusinessAppointments(ws.business_id, from, to), [ws.business_id]);
  const people = new Map<string, { name: string; phone: string | null; count: number; last: string }>();
  (q.data ?? []).filter((a) => a.customer).forEach((a) => {
    const k = `${a.customer!.full_name}|${a.customer!.phone}`; const cur = people.get(k);
    people.set(k, { name: a.customer!.full_name || "Customer", phone: a.customer!.phone, count: (cur?.count ?? 0) + 1, last: !cur || a.starts_at > cur.last ? a.starts_at : cur.last });
  });
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Eyebrow>Customers</Eyebrow>
      <Display size={28}>Your customers</Display>
      <View style={{ height: 12 }} />
      {q.loading && !q.data ? <ActivityIndicator /> : people.size === 0 ? <Notice>No customers yet.</Notice> : [...people.values()].sort((a, b) => b.last.localeCompare(a.last)).map((p) => (
        <View key={p.name + p.phone} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 8 }}>
          <Text style={{ fontSize: 16 }}>{p.name}</Text>
          <Text style={{ color: c.stone, fontSize: 13 }}>{p.phone ?? "Contact hidden by your permissions"} · {p.count} booking{p.count > 1 ? "s" : ""} · last {formatManilaDateTime(p.last)}</Text>
        </View>))}
    </ScrollView>
  );
}
