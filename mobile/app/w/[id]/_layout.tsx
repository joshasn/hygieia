import { Tabs, usePathname, useRouter } from "expo-router";
import { ArrowLeftRight, Bell, CalendarCheck, CalendarDays, ChevronLeft, ChevronsUpDown, Ellipsis, LayoutDashboard, UserRound, Users, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { ColorValue, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Badge, Icon, radius, sp } from "../../../src/components/biz";
import { WorkspaceSelector } from "../../../src/components/WorkspaceSelector";
import { buildNav } from "../../../src/components/workspace-nav";
import { fetchNotifications } from "../../../src/lib/applications";
import { useAuth } from "../../../src/lib/auth";
import { useAsync } from "../../../src/lib/hooks";
import { WorkspaceProvider, useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const WIDE = 820;
const TAB_SEGMENTS = ["", "calendar", "bookings", "customers", "more"];
const HIDDEN = ["services", "staff", "profile", "location", "portfolio", "ai-receptionist", "ai-marketing", "inspiration", "analytics", "billing", "settings", "help", "rules", "schedules", "blocked", "time-off"];

/** Reachable by navigation but not shown in the tab bar. (`href: null` would mark the tab hidden, and hidden tabs redirect.) */
const OFF_BAR = { tabBarButton: () => null, tabBarItemStyle: { display: "none" as const } };

function useCurrentSegment(id: string) {
  const p = usePathname();
  const rest = p.replace(new RegExp(`^/w/${id}/?`), "");
  return rest.split("/")[0] ?? "";
}

function RoleBadge() {
  const { ws } = useWorkspace();
  return <Badge label={ws.role === "owner" ? "Owner" : ws.role === "manager" ? "Manager" : "Employee"} tone="neutral" />;
}

/** Wide screens: persistent sidebar (brand, business, grouped navigation, mode switcher). */
function Sidebar() {
  const { ws } = useWorkspace();
  const router = useRouter();
  const { session } = useAuth();
  const seg = useCurrentSegment(ws.business_id);
  const nav = buildNav(ws);
  return (
    <View style={{ width: 264, backgroundColor: c.paper, borderRightWidth: 1, borderRightColor: c.line }}>
      <ScrollView contentContainerStyle={{ padding: sp.lg }}>
        <Text style={{ fontSize: 13, fontWeight: "700", letterSpacing: 3, color: c.ink, marginBottom: sp.lg }}>HYGIEIA</Text>
        <View style={{ paddingBottom: sp.lg, borderBottomWidth: 1, borderBottomColor: c.line }}><WorkspaceSelector label={ws.name} caption={`${ws.role === "owner" ? "Owner" : ws.role === "manager" ? "Manager" : "Employee"} · Business mode`} active={ws.business_id} /></View>
        {nav.map((sec) => (
          <View key={sec.title} style={{ marginTop: sp.lg }}>
            <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.8, color: c.stone, marginBottom: 6, paddingHorizontal: sp.sm }}>{sec.title.toUpperCase()}</Text>
            {sec.items.map((it) => {
              const active = it.segment === seg;
              return (
                <Pressable key={it.key} onPress={() => router.navigate((it.segment ? `/w/${ws.business_id}/${it.segment}` : `/w/${ws.business_id}`) as never)} accessibilityRole="button" accessibilityState={{ selected: active }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: sp.md, minHeight: 40, paddingHorizontal: sp.sm, borderRadius: radius, backgroundColor: active ? c.sand : pressed ? c.ivory : "transparent" })}>
                  <Icon as={it.icon} size={17} color={active ? c.ink : c.stone} />
                  <Text style={{ flex: 1, fontSize: 14, color: active ? c.ink : c.stone, fontWeight: active ? "600" : "400" }}>{it.label}</Text>
                  {it.soon ? <Text style={{ fontSize: 10, color: c.stone }}>Soon</Text> : null}
                </Pressable>);
            })}
          </View>))}
      </ScrollView>
      <View style={{ padding: sp.lg, borderTopWidth: 1, borderTopColor: c.line, gap: sp.sm }}>
        <Text numberOfLines={1} style={{ fontSize: 12, color: c.stone }}>{session?.user.email}</Text>
        <Pressable onPress={() => router.replace("/account")} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: sp.sm, minHeight: 40, paddingHorizontal: sp.md, borderWidth: 1, borderColor: c.line, borderRadius: radius }}>
          <Icon as={ArrowLeftRight} size={16} /><Text style={{ fontSize: 13, fontWeight: "600", color: c.ink }}>Switch to Customer mode</Text></Pressable>
      </View>
    </View>
  );
}

/** Top bar for every workspace page: back (sub-pages) or business, notifications, mode switch. */
function TopBar({ title }: { title: string }) {
  const { ws } = useWorkspace();
  const router = useRouter();
  const { session } = useAuth();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const seg = useCurrentSegment(ws.business_id);
  const sub = !TAB_SEGMENTS.includes(seg);
  const unread = useAsync(() => (session ? fetchNotifications(session.user.id).then((n) => n.filter((x) => !x.read_at).length) : Promise.resolve(0)), [session?.user.id, seg]);
  const wide = width >= WIDE;
  return (
    <View style={{ paddingTop: wide ? 0 : insets.top, backgroundColor: c.paper, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: sp.lg, gap: sp.md }}>
        {sub ? (
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace(`/w/${ws.business_id}/more`))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}><Icon as={ChevronLeft} size={22} /></Pressable>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600", color: c.ink }}>{title}</Text>
          {!wide && !sub ? (
            <Pressable onPress={() => router.push({ pathname: "/workspaces", params: { active: ws.business_id } })} accessibilityRole="button" accessibilityLabel={`${ws.name}. Switch workspace`} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 20 }}>
              <Text numberOfLines={1} style={{ fontSize: 12, color: c.stone, flexShrink: 1 }}>{ws.name}</Text><Icon as={ChevronsUpDown} size={13} color={c.stone} />
            </Pressable>) : null}
        </View>
        {!wide && <RoleBadge />}
        <Pressable onPress={() => router.push("/notifications")} accessibilityRole="button" accessibilityLabel="Notifications" hitSlop={8} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
          <Icon as={Bell} size={20} />
          {(unread.data ?? 0) > 0 && <View style={{ position: "absolute", top: 5, right: 4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: c.clay, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}><Text style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>{unread.data}</Text></View>}
        </Pressable>
        {!wide && <Pressable onPress={() => router.replace("/account")} accessibilityRole="button" accessibilityLabel="Switch to customer mode" hitSlop={8} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><Icon as={ArrowLeftRight} size={19} /></Pressable>}
      </View>
    </View>
  );
}

const tabIcon = (I: LucideIcon) => ({ color }: { color: ColorValue }) => <I size={24} color={color as string} strokeWidth={1.75} />;

function Shell() {
  const { ws, isStaffMode, can } = useWorkspace();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= WIDE;
  const mgr = !isStaffMode;
  const label = (m: string, s: string) => (mgr ? m : s);
  const hidden = HIDDEN.map((name) => <Tabs.Screen key={name} name={name} options={{ ...OFF_BAR, title: titleFor(name) }} />);
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.ivory }}>
      {wide && <Sidebar />}
      <View style={{ flex: 1 }}>
        <Tabs backBehavior="history"
          tabBar={wide ? () => null : undefined}
          screenOptions={{
            header: ({ options }) => <TopBar title={String(options.title ?? ws.name)} />,
            tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.stone,
            tabBarStyle: { backgroundColor: c.paper, borderTopColor: c.line, borderTopWidth: 1, height: 58 + Math.max(insets.bottom, 6), paddingTop: 6, paddingBottom: Math.max(insets.bottom, 6) },
            tabBarItemStyle: { paddingVertical: 2 },
            tabBarLabelStyle: { fontSize: 11, fontWeight: "500", marginTop: 2 }, tabBarAllowFontScaling: false, tabBarHideOnKeyboard: true,
          }}>
          <Tabs.Screen name="index" options={{ title: label("Overview", "My Dashboard"), tabBarLabel: label("Overview", "Dashboard"), tabBarIcon: tabIcon(LayoutDashboard) }} />
          <Tabs.Screen name="calendar" options={{ title: label("Calendar", "My Schedule"), tabBarLabel: label("Calendar", "Schedule"), tabBarIcon: tabIcon(CalendarDays) }} />
          <Tabs.Screen name="bookings" options={{ title: label("Bookings", "My Appointments"), tabBarLabel: label("Bookings", "Appointments"), tabBarIcon: tabIcon(CalendarCheck) }} />
          <Tabs.Screen name="customers" options={{ title: "Customers", tabBarIcon: tabIcon(Users), ...(mgr && can("view_all_appointments") ? {} : OFF_BAR) }} />
          <Tabs.Screen name="more" options={{ title: label("More", "My Profile"), tabBarLabel: label("More", "Profile"), tabBarIcon: tabIcon(mgr ? Ellipsis : UserRound) }} />
          {hidden}
        </Tabs>
      </View>
    </View>
  );
}

function titleFor(name: string) {
  const t: Record<string, string> = { services: "Services", staff: "Employees", profile: "Business Profile", location: "Business Location", portfolio: "My Portfolio", "ai-receptionist": "AI Receptionist", "ai-marketing": "AI Marketing", inspiration: "Inspiration Gallery",
    analytics: "Analytics", billing: "Subscription & Billing", settings: "Settings", help: "Help & Support", rules: "Booking rules", schedules: "Employee schedules", blocked: "Blocked dates", "time-off": "Time off" };
  return t[name] ?? name;
}

export default function WorkspaceLayout() {
  const { id } = useLocalSearchParamsSafe();
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={[]}><WorkspaceProvider businessId={id}><Shell /></WorkspaceProvider></SafeAreaView>;
}
import { useLocalSearchParams } from "expo-router";
function useLocalSearchParamsSafe() { const { id } = useLocalSearchParams<{ id: string }>(); return { id: String(id) }; }
