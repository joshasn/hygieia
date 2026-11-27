import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../../src/components/ui";
import { hm, STATUS_TEXT } from "../../../src/components/DayCalendar";
import { formatManilaDateTime, formatPHP, manilaDate, manilaToISO } from "../../../src/config/locale";
import { fetchBusinessAppointments, fetchBusinessStats, fetchFinancials, fetchMyWeeklyHours, fetchOrphanedStaff, fetchTimeOff } from "../../../src/lib/data";
import { useAuth } from "../../../src/lib/auth";
import { useAsync, useRealtime } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const tile = (k: string, v: string | number) => (
  <View key={k} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingVertical: 12, paddingHorizontal: 14, minWidth: 100, flexGrow: 1 }}>
    <Text style={{ fontSize: 11, color: c.stone }}>{k.toUpperCase()}</Text><Text style={{ fontSize: 22 }}>{v}</Text></View>);

export default function Home() {
  const { ws, isStaffMode, can } = useWorkspace();
  const router = useRouter();
  const bid = ws.business_id;
  const todayFrom = manilaToISO(manilaDate(0), "00:00");
  const todayTo = new Date(new Date(todayFrom).getTime() + 86400000).toISOString();
  const weekTo = new Date(new Date(todayFrom).getTime() + 7 * 86400000).toISOString();
  const weekFrom = new Date(new Date(todayFrom).getTime() - 7 * 86400000).toISOString();
  const today = useAsync(() => fetchBusinessAppointments(bid, todayFrom, todayTo), [bid]);
  const upcoming = useAsync(() => fetchBusinessAppointments(bid, new Date().toISOString(), weekTo), [bid]);
  const recent = useAsync(() => fetchBusinessStats(bid, weekFrom, weekTo), [bid]);
  const fin = useAsync(() => (can("view_financials") ? fetchFinancials(bid, todayFrom, weekTo) : Promise.resolve(null)), [bid]);
  const pending = useAsync(() => (can("approve_time_off") ? fetchTimeOff(bid, true) : Promise.resolve([])), [bid]);
  const orphans = useAsync(() => (ws.role !== "staff" && can("manage_appointments") ? fetchOrphanedStaff(bid) : Promise.resolve([])), [bid]);
  const hours = useAsync(() => (ws.staff_id ? fetchMyWeeklyHours(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const refresh = () => { today.reload(); upcoming.reload(); recent.reload(); };
  useRealtime("appointments", `business_id=eq.${bid}`, refresh, `home-${bid}`);

  const live = (upcoming.data ?? []).filter((a) => a.status === "confirmed" || a.status === "pending_payment");
  const next = live[0];
  const todays = (today.data ?? []).filter((a) => a.status === "confirmed" || a.status === "completed" || a.status === "pending_payment");
  const wd = new Date(Date.now() + 8 * 3600000).getUTCDay();
  const myHours = (hours.data ?? []).find((h) => h.weekday === wd);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
      <Eyebrow>{isStaffMode ? "My dashboard" : "Overview"}</Eyebrow>
      <Display size={30}>{isStaffMode ? "Today" : ws.name}</Display>
      {ws.status === "suspended" && <Notice kind="error">This business is suspended. Bookings and changes are disabled.</Notice>}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
        {tile("Today", todays.length)}
        {tile("Upcoming (7d)", live.length)}
        {tile("Completed (7d)", recent.data?.completed ?? 0)}
        {tile("Cancelled (7d)", recent.data?.cancelled ?? 0)}
        {fin.data && tile("Deposits (7d)", formatPHP(fin.data.deposits_minor))}
      </View>

      <Text style={{ marginTop: 24, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>{isStaffMode ? "MY NEXT APPOINTMENT" : "NEXT BOOKING"}</Text>
      {upcoming.loading && !upcoming.data ? <ActivityIndicator /> : next ? (
        <View style={{ borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, padding: 14 }}>
          <Text style={{ fontSize: 17 }}>{formatManilaDateTime(next.starts_at)}</Text>
          <Text style={{ marginTop: 4 }}>{next.service?.name ?? "Service"} · {next.customer?.full_name || "Customer"}</Text>
          {!isStaffMode && <Text style={{ color: c.stone, fontSize: 13 }}>With {next.staff?.display_name ?? "—"}</Text>}
          <Text style={{ fontSize: 12, color: c.sage, marginTop: 4 }}>{STATUS_TEXT[next.status]} · {next.reference}</Text>
        </View>) : <Notice>Nothing coming up.</Notice>}

      {isStaffMode && myHours && <Notice>Working today: {myHours.is_closed ? "day off" : `${myHours.opens} – ${myHours.closes}`}. Follows the business hours when you have no custom schedule.</Notice>}
      {!isStaffMode && (pending.data ?? []).length > 0 && (
        <Pressable onPress={() => router.push({ pathname: "/time-off/[id]", params: { id: bid } })} style={{ borderWidth: 1, borderColor: c.clay, backgroundColor: c.paper, padding: 14, marginTop: 16 }}>
          <Text>{(pending.data ?? []).length} time-off request{(pending.data ?? []).length > 1 ? "s" : ""} waiting for review ›</Text></Pressable>)}

      {(orphans.data ?? []).map((o) => (
        <Pressable key={o.staff_id} onPress={() => router.push({ pathname: "/staff-remove/[id]", params: { id: bid, staff: o.staff_id, mode: "resolve" } })} style={{ borderWidth: 1, borderColor: c.danger, backgroundColor: c.paper, padding: 14, marginTop: 16 }}>
          <Text style={{ color: c.danger }}>Needs attention</Text>
          <Text>{o.staff_name} is deactivated but still has {o.appointments} upcoming appointment{o.appointments === 1 ? "" : "s"}. Reassign or cancel them ›</Text></Pressable>))}

      <View style={{ marginTop: 20, gap: 10 }}>
        <Button title="Notifications" variant="secondary" onPress={() => router.push("/notifications")} />
      </View>
    </ScrollView>
  );
}
