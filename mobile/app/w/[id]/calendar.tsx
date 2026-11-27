import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { Chips } from "../../../src/components/forms";
import { DayCalendar, hm, shiftDate, STATUS_TEXT } from "../../../src/components/DayCalendar";
import { Button, Display, Eyebrow, Notice } from "../../../src/components/ui";
import { formatHM, formatManilaDay, manilaDate, manilaToISO } from "../../../src/config/locale";
import { fetchBusinessAppointments, fetchMyBlocked, fetchMyBreaks, fetchMyWeeklyHours } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type View_ = "day" | "week" | "month";

/** A range of days with each day's bookings; used by the week and month views. */
function useRange(bid: string, startYMD: string, days: number) {
  const from = manilaToISO(startYMD, "00:00");
  const to = new Date(new Date(from).getTime() + days * 86400000).toISOString();
  return useAsync(() => fetchBusinessAppointments(bid, from, to), [bid, startYMD, days]);
}
const dowOf = (ymd: string) => new Date(new Date(`${ymd}T00:00:00+08:00`).getTime() + 8 * 3600000).getUTCDay();
const ymdOf = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; };

export default function CalendarTab() {
  const { ws, isStaffMode, can } = useWorkspace();
  const bid = ws.business_id;
  const [mode, setMode] = useState<View_>("day");
  const [anchor, setAnchor] = useState(manilaDate(0));
  const weekStart = shiftDate(anchor, -dowOf(anchor));
  const monthFirst = `${anchor.slice(0, 8)}01`;
  const monthDays = new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0).getDate();
  const week = useRange(bid, weekStart, 7);
  const month = useRange(bid, monthFirst, monthDays);
  const hours = useAsync(() => (ws.staff_id ? fetchMyWeeklyHours(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const breaks = useAsync(() => (ws.staff_id ? fetchMyBreaks(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const off = useAsync(() => fetchMyBlocked(bid), [bid]);

  const byDay = (list: typeof week.data) => { const m = new Map<string, NonNullable<typeof list>>(); (list ?? []).filter((a) => a.status !== "expired").forEach((a) => { const k = ymdOf(a.starts_at); m.set(k, [...(m.get(k) ?? []), a]); }); return m; };
  const wk = byDay(week.data), mo = byDay(month.data);
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(weekStart, i));
  const jump = (n: number) => setAnchor(mode === "month" ? shiftDate(monthFirst, n > 0 ? monthDays : -1) : shiftDate(anchor, n * (mode === "week" ? 7 : 1)));

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Eyebrow>{isStaffMode ? "My schedule" : "Calendar"}</Eyebrow>
      <Display size={28}>{isStaffMode ? "Schedule" : "Bookings"}</Display>
      <View style={{ height: 12 }} />
      <Chips options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} value={mode} onChange={(v) => setMode(v as View_)} />

      {mode === "day" && <DayCalendar businessId={bid} canCancel={can("cancel_bookings")} canMark={can("mark_appointments") || can("manage_appointments")} showMoney={can("view_financials")} />}

      {mode !== "day" && <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
        <View style={{ flex: 1 }}><Button title="‹" variant="secondary" onPress={() => jump(-1)} /></View>
        <View style={{ flex: 2 }}><Button title="Today" variant="secondary" onPress={() => setAnchor(manilaDate(0))} /></View>
        <View style={{ flex: 1 }}><Button title="›" variant="secondary" onPress={() => jump(1)} /></View>
      </View>}

      {mode === "week" && (week.loading && !week.data ? <ActivityIndicator /> : days.map((d) => {
        const list = wk.get(d) ?? []; const h = (hours.data ?? []).find((x) => x.weekday === dowOf(d));
        return (
          <View key={d} style={{ borderWidth: 1, borderColor: d === manilaDate(0) ? c.ink : c.line, backgroundColor: c.paper, padding: 12, marginBottom: 8 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontSize: 15 }}>{formatManilaDay(d)}</Text>
              <Text style={{ fontSize: 12, color: c.stone }}>{isStaffMode && h ? (h.is_closed ? "Day off" : `${formatHM(h.opens!)}–${formatHM(h.closes!)}`) : `${list.length} booking${list.length === 1 ? "" : "s"}`}</Text></View>
            {list.map((a) => <Text key={a.id} style={{ fontSize: 13, color: c.stone, marginTop: 4 }}>{hm(a.starts_at)} · {a.service?.name} · {a.customer?.full_name || "Customer"} · {STATUS_TEXT[a.status]}</Text>)}
          </View>); }))}

      {mode === "month" && (month.loading && !month.data ? <ActivityIndicator /> : <>
        <Text style={{ fontSize: 18, marginBottom: 10 }}>{new Date(`${monthFirst}T12:00:00+08:00`).toLocaleString("en-PH", { month: "long", year: "numeric", timeZone: "Asia/Manila" })}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {DOW.map((d) => <Text key={d} style={{ width: "14.28%", textAlign: "center", fontSize: 11, color: c.stone, marginBottom: 6 }}>{d}</Text>)}
          {Array.from({ length: dowOf(monthFirst) }, (_, i) => <View key={`b${i}`} style={{ width: "14.28%", height: 48 }} />)}
          {Array.from({ length: monthDays }, (_, i) => { const d = shiftDate(monthFirst, i); const n = (mo.get(d) ?? []).filter((a) => a.status === "confirmed" || a.status === "pending_payment" || a.status === "completed").length;
            return <Pressable key={d} onPress={() => { setAnchor(d); setMode("day"); }} style={{ width: "14.28%", height: 48, alignItems: "center", justifyContent: "center", borderWidth: d === manilaDate(0) ? 1 : 0, borderColor: c.ink }}>
              <Text style={{ fontSize: 14 }}>{Number(d.slice(8))}</Text>{n > 0 && <Text style={{ fontSize: 10, color: c.clay }}>● {n}</Text>}</Pressable>; })}
        </View></>)}

      {isStaffMode && <>
        <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>MY WORKING HOURS</Text>
        {(hours.data ?? []).length === 0 ? <Notice>You follow the business opening hours.</Notice> : [1, 2, 3, 4, 5, 6, 0].map((wd) => { const h = (hours.data ?? []).find((x) => x.weekday === wd); return (
          <View key={wd} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 }}><Text style={{ color: c.stone }}>{DOW[wd]}</Text><Text>{!h || h.is_closed ? "Off" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`}</Text></View>); })}
        <Text style={{ marginTop: 18, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>BREAKS</Text>
        {(breaks.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>No regular breaks.</Text> : (breaks.data ?? []).map((b) => <Text key={b.id} style={{ paddingVertical: 3 }}>{DOW[b.weekday]} · {formatHM(b.starts.slice(0, 5))} – {formatHM(b.ends.slice(0, 5))}</Text>)}
        <Text style={{ marginTop: 18, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>DAYS OFF & CLOSURES</Text>
        {(off.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>None coming up.</Text> : (off.data ?? []).map((b) => <Text key={b.id} style={{ paddingVertical: 3 }}>{formatManilaDay(ymdOf(b.starts_at))}{ymdOf(b.starts_at) !== ymdOf(new Date(new Date(b.ends_at).getTime() - 1000).toISOString()) ? ` → ${formatManilaDay(ymdOf(new Date(new Date(b.ends_at).getTime() - 1000).toISOString()))}` : ""} · {b.reason ?? "Off"}{b.staff_id ? "" : " (business closed)"}</Text>)}
      </>}
    </ScrollView>
  );
}
