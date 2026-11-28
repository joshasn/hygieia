import { Search, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Avatar, Card, EmptyState, Icon, Loading, Page, PageTitle, radius, sp } from "../../../src/components/biz";
import { formatManilaDateTime } from "../../../src/config/locale";
import { fetchBusinessAppointments } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

/** Customers who have booked here, derived from bookings the viewer can see. Contact details follow the viewer's permission. */
export default function Customers() {
  const { ws } = useWorkspace();
  const [term, setTerm] = useState("");
  const from = new Date(Date.now() - 365 * 86400000).toISOString();
  const to = new Date(Date.now() + 180 * 86400000).toISOString();
  const q = useAsync(() => fetchBusinessAppointments(ws.business_id, from, to), [ws.business_id]);
  const people = useMemo(() => {
    const m = new Map<string, { name: string; phone: string | null; count: number; last: string }>();
    (q.data ?? []).filter((a) => a.customer && a.status !== "expired").forEach((a) => {
      const k = `${a.customer!.full_name}|${a.customer!.phone}`; const cur = m.get(k);
      m.set(k, { name: a.customer!.full_name || "Customer", phone: a.customer!.phone, count: (cur?.count ?? 0) + 1, last: !cur || a.starts_at > cur.last ? a.starts_at : cur.last });
    });
    const t = term.trim().toLowerCase();
    return [...m.values()].filter((p) => !t || p.name.toLowerCase().includes(t) || (p.phone ?? "").includes(t)).sort((a, b) => b.last.localeCompare(a.last));
  }, [q.data, term]);

  return (
    <Page>
      <PageTitle title="Customers" subtitle={`${people.length} customer${people.length === 1 ? "" : "s"}`} />
      <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.line, borderRadius: radius, backgroundColor: c.paper, paddingHorizontal: sp.md, minHeight: 44, gap: sp.sm, marginBottom: sp.lg }}>
        <Icon as={Search} size={16} color={c.stone} />
        <TextInput value={term} onChangeText={setTerm} placeholder="Search by name or phone" placeholderTextColor="#9a928a" style={{ flex: 1, fontSize: 14, color: c.ink }} autoCapitalize="none" />
      </View>
      {q.loading && !q.data ? <Loading /> : people.length === 0 ? <EmptyState icon={Users} title={term ? "No matches" : "No customers yet"} body={term ? undefined : "People who book with you will appear here."} /> :
        people.map((p) => (
          <Card key={p.name + p.phone} style={{ marginBottom: sp.sm, flexDirection: "row", alignItems: "center", gap: sp.md }}>
            <Avatar name={p.name} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, color: c.ink }} numberOfLines={1}>{p.name}</Text>
              <Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{p.phone ?? "Contact hidden by your permissions"}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}><Text style={{ fontSize: 14, color: c.ink }}>{p.count} booking{p.count > 1 ? "s" : ""}</Text><Text style={{ fontSize: 11, color: c.stone }}>{formatManilaDateTime(p.last).split(",")[0]}</Text></View>
          </Card>))}
    </Page>
  );
}
