import { useRouter } from "expo-router";
import { BriefcaseBusiness, CalendarCheck, CalendarClock, CalendarDays, CircleX, Images, TriangleAlert, UserPlus, Users, Wallet, CircleCheck, Clock } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppointmentRow } from "../../../src/components/AppointmentRow";
import { AppointmentSheet } from "../../../src/components/AppointmentSheet";
import { BarChart } from "../../../src/components/Charts";
import { Button, Card, EmptyState, Group, KPI, Loading, Page, PageTitle, Row, SectionLabel, sp } from "../../../src/components/biz";
import { formatManilaDay, formatPHP, manilaDate, manilaToISO } from "../../../src/config/locale";
import { compute, fetchAnalyticsRows } from "../../../src/lib/analytics";
import { fetchBusinessAppointments, fetchMyWeeklyHours, fetchOrphanedStaff, fetchTimeOff, type BizAppointment } from "../../../src/lib/data";
import { useAsync, useRealtime } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const weekLabels = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(Date.now() - (n - 1 - i) * 7 * 86400000 + 8 * 3600000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; });

export default function Overview() {
  const { ws, isStaffMode, can } = useWorkspace();
  const router = useRouter();
  const bid = ws.business_id;
  const go = (seg: string) => router.navigate(`/w/${bid}/${seg}` as never);
  const [open, setOpen] = useState<BizAppointment | null>(null);

  const todayFrom = manilaToISO(manilaDate(0), "00:00");
  const todayTo = new Date(new Date(todayFrom).getTime() + 86400000).toISOString();
  const weekTo = new Date(new Date(todayFrom).getTime() + 7 * 86400000).toISOString();
  const rows = useAsync(() => fetchAnalyticsRows(bid), [bid]);
  const today = useAsync(() => fetchBusinessAppointments(bid, todayFrom, todayTo), [bid]);
  const upcoming = useAsync(() => fetchBusinessAppointments(bid, new Date().toISOString(), weekTo), [bid]);
  const pending = useAsync(() => (can("approve_time_off") ? fetchTimeOff(bid, true) : Promise.resolve([])), [bid]);
  const orphans = useAsync(() => (!isStaffMode && can("manage_appointments") ? fetchOrphanedStaff(bid) : Promise.resolve([])), [bid]);
  const hours = useAsync(() => (ws.staff_id ? fetchMyWeeklyHours(ws.staff_id) : Promise.resolve([])), [ws.staff_id]);
  const refresh = () => { rows.reload(); today.reload(); upcoming.reload(); };
  useRealtime("appointments", `business_id=eq.${bid}`, refresh, `home-${bid}`);

  const k = compute(rows.data ?? []);
  const live = (a: BizAppointment) => a.status === "confirmed" || a.status === "pending_payment";
  const todays = (today.data ?? []).filter((a) => live(a) || a.status === "completed");
  const soon = (upcoming.data ?? []).filter(live);
  const wd = new Date(Date.now() + 8 * 3600000).getUTCDay();
  const myHours = (hours.data ?? []).find((h) => h.weekday === wd);
  const loading = (rows.loading && !rows.data) || (today.loading && !today.data);
  const labels = weekLabels(8);
  const showRevenue = can("view_financials");

  const actions = [
    can("manage_services") && { icon: BriefcaseBusiness, title: "Add a service", seg: "services" },
    can("manage_staff") && { icon: UserPlus, title: "Invite employees", seg: "staff" },
    (can("manage_staff_schedules") || can("manage_business_settings")) && { icon: CalendarClock, title: "Manage availability", seg: "schedules" },
    { icon: CalendarDays, title: "View calendar", seg: "calendar" },
    can("manage_portfolio") && { icon: Images, title: "Update portfolio", seg: "portfolio" },
  ].filter(Boolean) as { icon: typeof Users; title: string; seg: string }[];

  return (
    <Page>
      <PageTitle title={isStaffMode ? "My dashboard" : "Overview"} subtitle={formatManilaDay(manilaDate(0))} />
      {ws.status === "suspended" && <Card style={{ borderColor: "#ecc9c2", backgroundColor: "#f9eeeb", marginBottom: sp.md }}><Text style={{ color: "#9b3426", fontSize: 13 }}>This business is suspended. New bookings and changes are disabled.</Text></Card>}

      {loading ? <Loading /> : (<>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.md }}>
          <KPI label={isStaffMode ? "My appointments today" : "Today's appointments"} value={k.today} icon={CalendarCheck} />
          <KPI label="Upcoming" value={k.upcoming} icon={Clock} hint="Confirmed and awaiting payment" />
          {!isStaffMode && <KPI label="Total customers" value={k.customers} icon={Users} />}
          {!isStaffMode && showRevenue && <KPI label="Revenue this month" value={formatPHP(k.monthlyRevenue)} icon={Wallet} hint="Completed bookings" />}
          <KPI label="Completion rate" value={pct(k.completionRate)} icon={CircleCheck} hint="Last 90 days" />
          <KPI label="Cancellation rate" value={pct(k.cancellationRate)} icon={CircleX} hint="Last 90 days" />
        </View>

        {isStaffMode && myHours && <Card style={{ marginTop: sp.md }}><Text style={{ fontSize: 13, color: c.stone }}>Working today</Text><Text style={{ fontSize: 15, color: c.ink, marginTop: 2 }}>{myHours.is_closed ? "Day off" : `${myHours.opens} – ${myHours.closes}`}</Text></Card>}

        {!isStaffMode && (pending.data ?? []).length > 0 && <View style={{ marginTop: sp.md }}><Group><Row icon={TriangleAlert} title={`${(pending.data ?? []).length} time-off request${(pending.data ?? []).length > 1 ? "s" : ""} to review`} subtitle="Approve or reject" onPress={() => go("time-off")} last /></Group></View>}
        {(orphans.data ?? []).map((o) => <View key={o.staff_id} style={{ marginTop: sp.md }}><Group><Row icon={TriangleAlert} title={`${o.staff_name}: ${o.appointments} appointment${o.appointments === 1 ? "" : "s"} need attention`} subtitle="Deactivated professional with upcoming bookings" onPress={() => router.push({ pathname: "/staff-remove/[id]", params: { id: bid, staff: o.staff_id, mode: "resolve" } })} last /></Group></View>)}

        <SectionLabel right={<Button title="Calendar" size="sm" variant="ghost" onPress={() => go("calendar")} />}>{isStaffMode ? "My schedule today" : "Today's schedule"}</SectionLabel>
        {todays.length === 0 ? <EmptyState icon={CalendarDays} title="No appointments today" body={isStaffMode ? "Nothing is scheduled for you today." : "Bookings for today will appear here as they come in."} /> : todays.map((a) => <AppointmentRow key={a.id} a={a} showStaff={!isStaffMode} onPress={() => setOpen(a)} />)}

        <SectionLabel right={<Button title="All bookings" size="sm" variant="ghost" onPress={() => go("bookings")} />}>{isStaffMode ? "My upcoming" : "Upcoming appointments"}</SectionLabel>
        {soon.length === 0 ? <EmptyState icon={CalendarCheck} title="Nothing coming up" body="Upcoming appointments for the next 7 days will show here." /> : soon.slice(0, 6).map((a) => <AppointmentRow key={a.id} a={a} showDate showStaff={!isStaffMode} onPress={() => setOpen(a)} />)}

        {!isStaffMode && (can("view_operational_analytics") || showRevenue) && (<>
          <SectionLabel right={<Button title="Analytics" size="sm" variant="ghost" onPress={() => go("analytics")} />}>Business performance · last 8 weeks</SectionLabel>
          {!k.hasData ? <EmptyState title="No data yet" body="Booking and revenue trends appear once appointments have been made." /> : (
            <Card>
              <Text style={{ fontSize: 13, fontWeight: "600", color: c.ink, marginBottom: sp.sm }}>Bookings per week</Text>
              <BarChart values={k.bookings} labels={labels} />
              {showRevenue && <><View style={{ height: sp.lg }} /><Text style={{ fontSize: 13, fontWeight: "600", color: c.ink, marginBottom: sp.sm }}>Revenue per week (completed)</Text><BarChart values={k.revenue.map((m) => m / 100)} labels={labels} format={(n) => `₱${Math.round(n)}`} /></>}
              <View style={{ height: sp.lg }} /><Text style={{ fontSize: 13, fontWeight: "600", color: c.ink, marginBottom: sp.sm }}>New customers per week</Text><BarChart values={k.newCustomers} labels={labels} />
            </Card>)}
        </>)}

        {!isStaffMode && actions.length > 0 && (<><SectionLabel>Quick actions</SectionLabel><Group>{actions.map((a, i) => <Row key={a.seg} icon={a.icon} title={a.title} onPress={() => go(a.seg)} last={i === actions.length - 1} />)}</Group></>)}
      </>)}
      <AppointmentSheet appt={open} onClose={() => setOpen(null)} onChanged={() => { refresh(); setOpen(null); }} />
    </Page>
  );
}
