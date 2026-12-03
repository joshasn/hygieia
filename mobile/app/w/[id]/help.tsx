import { useRouter } from "expo-router";
import { Bell, CalendarCheck, CircleHelp, UserRound } from "lucide-react-native";
import { Card, Group, Page, PageTitle, Row, SectionLabel, sp } from "../../../src/components/biz";
import { Text, View } from "react-native";
import { c } from "../../../src/theme";

const TIPS = [
  ["How do bookings get confirmed?", "Customers book open times and get an instant confirmation. If a deposit is required, the booking is confirmed once the payment is verified."],
  ["Who can see what?", "Owners and managers see the whole business. Employees see only their own schedule and appointments."],
  ["How do I change someone's access?", "Open Employees, choose Manage on their card, then adjust role, permissions and services."],
  ["A customer can't find a time", "Check business hours, the professional's schedule, blocked dates and the minimum booking notice in Settings."],
];
export default function Help() {
  const router = useRouter();
  return (
    <Page>
      <PageTitle title="Help & Support" subtitle="Quick answers about running your workspace" />
      <SectionLabel>Common questions</SectionLabel>
      {TIPS.map(([q, a]) => (
        <Card key={q} style={{ marginBottom: sp.sm }}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: c.ink }}>{q}</Text>
          <Text style={{ fontSize: 13, color: c.stone, marginTop: 4, lineHeight: 19 }}>{a}</Text>
        </Card>))}
      <View style={{ marginTop: sp.lg }}><SectionLabel>Shortcuts</SectionLabel></View>
      <Group>
        <Row icon={Bell} title="Notifications" onPress={() => router.push("/notifications")} />
        <Row icon={CalendarCheck} title="My bookings as a customer" onPress={() => router.replace("/bookings")} />
        <Row icon={UserRound} title="Switch to Customer mode" onPress={() => router.replace("/account")} last />
      </Group>
      <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.lg }}><CircleHelp size={12} color={c.stone} /> Live chat and email support are not available in the app yet.</Text>
    </Page>
  );
}
