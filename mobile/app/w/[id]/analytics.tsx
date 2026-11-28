import { Banknote, CalendarCheck, CircleX, Users } from "lucide-react-native";
import { useMemo } from "react";
import { Text, View } from "react-native";
import { BarChart } from "../../../src/components/Charts";
import { Card, KPI, Loading, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { formatPHP } from "../../../src/config/locale";
import { compute, fetchAnalyticsRows } from "../../../src/lib/analytics";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const weekLabels = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(Date.now() - (n - 1 - i) * 7 * 86400000 + 8 * 3600000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; });

/** Everything here is computed from the business's real appointments. Nothing is estimated. */
export default function Analytics() {
  const { ws, can } = useWorkspace();
  const q = useAsync(() => fetchAnalyticsRows(ws.business_id), [ws.business_id]);
  const s = useMemo(() => (q.data ? compute(q.data) : null), [q.data]);
  const labels = weekLabels(8);
  const money = can("view_financials");
  const pct = (n: number | null) => (n == null ? "No data" : `${Math.round(n * 100)}%`);
  return (
    <Page>
      <PageTitle title="Analytics" subtitle="Last 8 weeks, from your real bookings" />
      {!s ? <Loading /> : <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.md }}>
          <View style={{ flexGrow: 1, flexBasis: 150 }}><KPI icon={CalendarCheck} label="Upcoming" value={s.upcoming} hint="confirmed" /></View>
          <View style={{ flexGrow: 1, flexBasis: 150 }}><KPI icon={Users} label="Customers" value={s.customers} /></View>
          {money && <View style={{ flexGrow: 1, flexBasis: 150 }}><KPI icon={Banknote} label="Revenue this month" value={formatPHP(s.monthlyRevenue)} hint="completed services" /></View>}
          <View style={{ flexGrow: 1, flexBasis: 150 }}><KPI icon={CircleX} label="Cancellation rate" value={pct(s.cancellationRate)} hint="90 days" /></View>
        </View>
        <Card style={{ marginTop: sp.lg }}><SectionLabel>Bookings per week</SectionLabel><BarChart values={s.bookings} labels={labels} /></Card>
        {money && <Card style={{ marginTop: sp.md }}><SectionLabel>Revenue per week</SectionLabel><BarChart values={s.revenue.map((m) => m / 100)} labels={labels} format={(n) => `₱${Math.round(n)}`} /></Card>}
        <Card style={{ marginTop: sp.md }}><SectionLabel>New customers per week</SectionLabel><BarChart values={s.newCustomers} labels={labels} /></Card>
        <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.md }}>Completion rate: {pct(s.completionRate)} over the last 90 days.</Text>
      </>}
    </Page>
  );
}
