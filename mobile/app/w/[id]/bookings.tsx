import { CalendarCheck, Search } from "lucide-react-native";
import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { AppointmentRow } from "../../../src/components/AppointmentRow";
import { AppointmentSheet } from "../../../src/components/AppointmentSheet";
import { EmptyState, Icon, Loading, Page, PageTitle, Segmented, radius, sp } from "../../../src/components/biz";
import { fetchBusinessAppointments, type BizAppointment } from "../../../src/lib/data";
import { useAsync, useRealtime } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

type Scope = "upcoming" | "past" | "cancelled";

export default function BookingsTab() {
  const { ws, isStaffMode } = useWorkspace();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState<BizAppointment | null>(null);
  const now = Date.now();
  const from = new Date(now - 60 * 86400000).toISOString();
  const to = new Date(now + 90 * 86400000).toISOString();
  const q = useAsync(() => fetchBusinessAppointments(ws.business_id, from, to), [ws.business_id]);
  useRealtime("appointments", `business_id=eq.${ws.business_id}`, q.reload, `bk-${ws.business_id}`);

  const list = useMemo(() => {
    const t = term.trim().toLowerCase();
    const live = (a: BizAppointment) => a.status === "confirmed" || a.status === "pending_payment";
    let rows = (q.data ?? []).filter((a) => scope === "upcoming" ? live(a) && new Date(a.ends_at).getTime() >= now : scope === "past" ? (a.status === "completed" || a.status === "no_show" || (live(a) && new Date(a.ends_at).getTime() < now)) : (a.status.startsWith("cancelled") || a.status === "refunded" || a.status === "expired"));
    if (t) rows = rows.filter((a) => [a.customer?.full_name ?? "", a.service?.name ?? "", a.reference, a.staff?.display_name ?? ""].some((x) => x.toLowerCase().includes(t)));
    return scope === "upcoming" ? rows : [...rows].reverse();
  }, [q.data, scope, term]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page>
      <PageTitle title={isStaffMode ? "My appointments" : "Bookings"} subtitle={isStaffMode ? "Assigned to you" : "All bookings, confirmed automatically"} />
      <Segmented options={[{ value: "upcoming", label: "Upcoming" }, { value: "past", label: "Past" }, { value: "cancelled", label: "Cancelled" }]} value={scope} onChange={setScope} />
      <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.line, borderRadius: radius, backgroundColor: c.paper, marginTop: sp.md, paddingHorizontal: sp.md, minHeight: 44, gap: sp.sm }}>
        <Icon as={Search} size={16} color={c.stone} />
        <TextInput value={term} onChangeText={setTerm} placeholder="Search customer, service or reference" placeholderTextColor="#9a928a" style={{ flex: 1, fontSize: 14, color: c.ink }} autoCapitalize="none" />
      </View>
      <View style={{ marginTop: sp.lg }}>
        {q.loading && !q.data ? <Loading /> : list.length === 0 ? <EmptyState icon={CalendarCheck} title={term ? "No matches" : scope === "upcoming" ? "No upcoming appointments" : scope === "past" ? "No past appointments" : "No cancelled bookings"} body={term ? "Try a different search." : undefined} /> :
          list.map((a) => <AppointmentRow key={a.id} a={a} showDate showStaff={!isStaffMode} onPress={() => setOpen(a)} />)}
      </View>
      <AppointmentSheet appt={open} onClose={() => setOpen(null)} onChanged={() => { q.reload(); setOpen(null); }} />
    </Page>
  );
}
