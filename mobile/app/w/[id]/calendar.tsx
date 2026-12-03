import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AppointmentRow } from "../../../src/components/AppointmentRow";
import { AppointmentSheet } from "../../../src/components/AppointmentSheet";
import { Badge, Button, Card, EmptyState, Group, Icon, Loading, Page, PageTitle, Row, Segmented, SectionLabel, sp, radius } from "../../../src/components/biz";
import { formatHM, formatManilaDay, manilaDate, manilaToISO } from "../../../src/config/locale";
import { fetchBusinessAppointments, fetchMyBlocked, fetchMyBreaks, fetchMyWeeklyHours, fetchStaff, type BizAppointment } from "../../../src/lib/data";
import { useAsync, useRealtime } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

type Mode = "day" | "week" | "month";
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATUS_FILTERS = [{ v: "all", l: "All" }, { v: "confirmed", l: "Confirmed" }, { v: "pending_payment", l: "Pending payment" }, { v: "completed", l: "Completed" }, { v: "cancelled", l: "Cancelled" }];
const dowOf = (ymd: string) => new Date(new Date(`${ymd}T00:00:00+08:00`).getTime() + 8 * 3600000).getUTCDay();
const ymdOf = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; };
const shift = (ymd: string, n: number) => { const t = new Date(new Date(`${ymd}T00:00:00+08:00`).getTime() + n * 86400000 + 8 * 3600000); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`; };

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ minHeight: 34, paddingHorizontal: 12, justifyContent: "center", borderRadius: radius, borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : c.paper, marginRight: sp.sm }}><Text style={{ fontSize: 13, color: active ? c.ivory : c.ink }}>{label}</Text></Pressable>;
}

export default function CalendarTab() {
  const { ws, isStaffMode, can } = useWorkspace();
  const bid = ws.business_id;
  const [mode, setMode] = useState<Mode>("day");
  const [anchor, setAnchor] = useState(manilaDate(0));
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [open, setOpen] = useState<BizAppointment | null>(null);

  const weekStart = shift(anchor, -dowOf(anchor));
  const monthFirst = `${anchor.slice(0, 8)}01`;
  const monthDays = new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0).getDate();
  const start = mode === "day" ? anchor : mode === "week" ? weekStart : monthFirst;
  const days = mode === "day" ? 1 : mode === "week" ? 7 : monthDays;
  const from = manilaToISO(start, "00:00");
  const to = new Date(new Date(from).getTime() + days * 86400000).toISOString();
  const q = useAsync(() => fetchBusinessAppointments(bid, from, to), [bid, start, days]);
  const staff = useAsync(() => (!isStaffMode ? fetchStaff(bid) : Promise.resolve([])), [bid]);
  const hours = useAsync(() => (ws.staff_id ? fetchMyWeeklyHours(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const breaks = useAsync(() => (ws.staff_id ? fetchMyBreaks(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const off = useAsync(() => (isStaffMode ? fetchMyBlocked(bid) : Promise.resolve([])), [bid]);
  useRealtime("appointments", `business_id=eq.${bid}`, q.reload, `cal-${bid}`);

  const filtered = useMemo(() => (q.data ?? []).filter((a) => {
    if (staffFilter !== "all" && a.staff_id !== staffFilter) return false;
    if (statusFilter === "cancelled") return a.status.startsWith("cancelled") || a.status === "expired";
    if (statusFilter !== "all" && a.status !== statusFilter) return false;
    return true;
  }), [q.data, staffFilter, statusFilter]);
  const byDay = useMemo(() => { const m = new Map<string, BizAppointment[]>(); filtered.forEach((a) => { const k = ymdOf(a.starts_at); m.set(k, [...(m.get(k) ?? []), a]); }); return m; }, [filtered]);

  const step = (n: number) => setAnchor(mode === "month" ? shift(monthFirst, n > 0 ? monthDays : -1) : shift(anchor, n * (mode === "week" ? 7 : 1)));
  const heading = mode === "day" ? formatManilaDay(anchor) : mode === "week" ? `${formatManilaDay(weekStart)} – ${formatManilaDay(shift(weekStart, 6))}` : new Date(`${monthFirst}T12:00:00+08:00`).toLocaleString("en-PH", { month: "long", year: "numeric", timeZone: "Asia/Manila" });
  const counts = (list: BizAppointment[]) => list.filter((a) => a.status === "confirmed" || a.status === "pending_payment" || a.status === "completed").length;

  return (
    <Page>
      <PageTitle title={isStaffMode ? "My schedule" : "Calendar"} subtitle="Philippine time" />
      <Segmented options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} value={mode} onChange={setMode} />

      <View style={{ flexDirection: "row", alignItems: "center", marginTop: sp.lg, gap: sp.sm }}>
        <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Previous" hitSlop={8} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.line, borderRadius: radius, backgroundColor: c.paper }}><Icon as={ChevronLeft} /></Pressable>
        <View style={{ flex: 1, alignItems: "center" }}><Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }} numberOfLines={1}>{heading}</Text></View>
        <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="Next" hitSlop={8} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.line, borderRadius: radius, backgroundColor: c.paper }}><Icon as={ChevronRight} /></Pressable>
        <Button title="Today" size="sm" variant="secondary" onPress={() => setAnchor(manilaDate(0))} />
      </View>

      {!isStaffMode && (staff.data ?? []).length > 1 && <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: sp.sm, marginTop: sp.md }}><FilterChip label="All employees" active={staffFilter === "all"} onPress={() => setStaffFilter("all")} />{(staff.data ?? []).map((m) => <FilterChip key={m.id} label={m.display_name} active={staffFilter === m.id} onPress={() => setStaffFilter(m.id)} />)}</View>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: sp.sm, marginTop: sp.md }}>{STATUS_FILTERS.map((f) => <FilterChip key={f.v} label={f.l} active={statusFilter === f.v} onPress={() => setStatusFilter(f.v)} />)}</View>

      <View style={{ marginTop: sp.lg }}>
        {q.loading && !q.data ? <Loading /> : mode === "day" ? (
          filtered.length === 0 ? <EmptyState icon={CalendarDays} title="No appointments" body={statusFilter !== "all" || staffFilter !== "all" ? "Nothing matches these filters on this day." : "No bookings on this day."} /> :
          <><Text style={{ fontSize: 12, color: c.stone, marginBottom: sp.sm }}>{counts(filtered)} appointment{counts(filtered) === 1 ? "" : "s"}</Text>{filtered.map((a) => <AppointmentRow key={a.id} a={a} showStaff={!isStaffMode} onPress={() => setOpen(a)} />)}</>
        ) : mode === "week" ? (
          Array.from({ length: 7 }, (_, i) => shift(weekStart, i)).map((d) => {
            const list = byDay.get(d) ?? []; const h = (hours.data ?? []).find((x) => x.weekday === dowOf(d));
            return (
              <View key={d} style={{ marginBottom: sp.md }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: sp.sm }}>
                  <Pressable onPress={() => { setAnchor(d); setMode("day"); }}><Text style={{ fontSize: 14, fontWeight: d === manilaDate(0) ? "700" : "600", color: c.ink }}>{formatManilaDay(d)}{d === manilaDate(0) ? "  ·  Today" : ""}</Text></Pressable>
                  <Text style={{ fontSize: 12, color: c.stone }}>{isStaffMode && h ? (h.is_closed ? "Day off" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`) : `${counts(list)} booking${counts(list) === 1 ? "" : "s"}`}</Text>
                </View>
                {list.length === 0 ? <Text style={{ fontSize: 12, color: c.stone, paddingBottom: sp.sm }}>No appointments</Text> : list.map((a) => <AppointmentRow key={a.id} a={a} showStaff={!isStaffMode} onPress={() => setOpen(a)} />)}
              </View>);
          })
        ) : (
          <Card>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {DOW.map((d) => <Text key={d} style={{ width: "14.28%", textAlign: "center", fontSize: 11, color: c.stone, marginBottom: sp.sm }}>{d}</Text>)}
              {Array.from({ length: dowOf(monthFirst) }, (_, i) => <View key={`b${i}`} style={{ width: "14.28%", height: 48 }} />)}
              {Array.from({ length: monthDays }, (_, i) => { const d = shift(monthFirst, i); const n = counts(byDay.get(d) ?? []);
                return <Pressable key={d} onPress={() => { setAnchor(d); setMode("day"); }} accessibilityRole="button" style={{ width: "14.28%", height: 48, alignItems: "center", justifyContent: "center", borderRadius: 4, backgroundColor: d === manilaDate(0) ? c.sand : "transparent" }}>
                  <Text style={{ fontSize: 14, color: c.ink, fontWeight: d === manilaDate(0) ? "700" : "400" }}>{Number(d.slice(8))}</Text>
                  {n > 0 ? <Text style={{ fontSize: 10, color: c.clay, fontWeight: "600" }}>{n}</Text> : null}</Pressable>; })}
            </View>
          </Card>)}
      </View>

      {isStaffMode && <>
        <SectionLabel>My working hours</SectionLabel>
        {(hours.data ?? []).length === 0 ? <Card><Text style={{ fontSize: 13, color: c.stone }}>You follow the business opening hours.</Text></Card> : <Group>{[1, 2, 3, 4, 5, 6, 0].map((wd, i) => { const h = (hours.data ?? []).find((x) => x.weekday === wd); return <Row key={wd} title={DOW[wd]} right={<Text style={{ fontSize: 14, color: c.ink, marginRight: sp.sm }}>{!h || h.is_closed ? "Off" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`}</Text>} last={i === 6} />; })}</Group>}
        <SectionLabel>Breaks</SectionLabel>
        {(breaks.data ?? []).length === 0 ? <Card><Text style={{ fontSize: 13, color: c.stone }}>No regular breaks.</Text></Card> : <Group>{(breaks.data ?? []).map((b, i, arr) => <Row key={b.id} title={DOW[b.weekday]} right={<Text style={{ fontSize: 14, marginRight: sp.sm }}>{formatHM(b.starts.slice(0, 5))} – {formatHM(b.ends.slice(0, 5))}</Text>} last={i === arr.length - 1} />)}</Group>}
        <SectionLabel>Days off and closures</SectionLabel>
        {(off.data ?? []).length === 0 ? <Card><Text style={{ fontSize: 13, color: c.stone }}>None coming up.</Text></Card> : <Group>{(off.data ?? []).map((b, i, arr) => <Row key={b.id} title={formatManilaDay(ymdOf(b.starts_at))} subtitle={`${b.reason ?? "Off"}${b.staff_id ? "" : " · business closed"}`} last={i === arr.length - 1} />)}</Group>}
      </>}
      <AppointmentSheet appt={open} onClose={() => setOpen(null)} onChanged={() => { q.reload(); setOpen(null); }} />
    </Page>
  );
}
export { Badge };
