import { Tabs, useLocalSearchParams, useRouter } from "expo-router";
import { ColorValue, Pressable, Text } from "react-native";
import { WorkspaceProvider, useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const icon = (g: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{g}</Text>;

function Shell() {
  const { ws, isStaffMode, can } = useWorkspace();
  const router = useRouter();
  const managerView = !isStaffMode;
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: c.ivory }, headerShadowVisible: false, headerTitleStyle: { fontSize: 16 },
      headerRight: () => <Pressable onPress={() => router.replace("/account")} style={{ paddingRight: 16 }}><Text style={{ color: c.ink, textDecorationLine: "underline" }}>Personal</Text></Pressable>,
      tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.stone, tabBarStyle: { backgroundColor: c.ivory, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 11 },
    }}>
      <Tabs.Screen name="index" options={{ title: managerView ? "Overview" : "My Dashboard", headerTitle: ws.name, tabBarIcon: icon("◐") }} />
      <Tabs.Screen name="calendar" options={{ title: managerView ? "Calendar" : "My Schedule", headerTitle: ws.name, tabBarIcon: icon("▦") }} />
      <Tabs.Screen name="bookings" options={{ title: managerView ? "Bookings" : "My Appointments", headerTitle: ws.name, tabBarIcon: icon("✓") }} />
      <Tabs.Screen name="customers" options={{ title: "Customers", headerTitle: ws.name, tabBarIcon: icon("☺"), href: managerView && can("view_all_appointments") ? undefined : null }} />
      <Tabs.Screen name="more" options={{ title: managerView ? "More" : "My Profile", headerTitle: ws.name, tabBarIcon: icon(managerView ? "…" : "○") }} />
    </Tabs>
  );
}

export default function WorkspaceLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WorkspaceProvider businessId={String(id)}><Shell /></WorkspaceProvider>;
}
