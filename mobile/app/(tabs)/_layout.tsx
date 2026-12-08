import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { u } from "../../src/theme";

const icon = (name: keyof typeof Ionicons.glyphMap, focusedName: keyof typeof Ionicons.glyphMap) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => <Ionicons name={focused ? focusedName : name} size={25} color={color as string} />;

/** UNIFAI customer navigation: Home · Discover · My Plan · Orders · Profile. HYGIEIA (beauty) screens stay as routes: /hygieia (inspiration home), explore, studio, bookings, discover. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: u.olive, tabBarInactiveTintColor: u.muted,
      tabBarStyle: { backgroundColor: u.cream, borderTopColor: u.edge, height: 60 + Math.max(insets.bottom, 6), paddingTop: 6, paddingBottom: Math.max(insets.bottom, 6) },
      tabBarItemStyle: { paddingVertical: 2 }, tabBarLabelStyle: { fontSize: 11, fontWeight: "500", marginTop: 2 }, tabBarAllowFontScaling: false, tabBarHideOnKeyboard: true,
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="browse" options={{ title: "Discover", tabBarIcon: icon("search-outline", "search") }} />
      <Tabs.Screen name="plan" options={{ title: "My Plan", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="orders" options={{ title: "Orders", tabBarIcon: icon("bag-handle-outline", "bag-handle") }} />
      <Tabs.Screen name="account" options={{ title: "Profile", tabBarIcon: icon("person-outline", "person") }} />
      {/* HYGIEIA (beauty) lives under UNIFAI: still routable, not tabs. */}
      <Tabs.Screen name="hygieia" options={{ title: "HYGIEIA", href: null }} />
      <Tabs.Screen name="explore" options={{ title: "Explore", href: null }} />
      <Tabs.Screen name="studio" options={{ title: "AI Studio", href: null }} />
      <Tabs.Screen name="bookings" options={{ title: "Bookings", href: null }} />
      <Tabs.Screen name="discover" options={{ title: "Professionals", href: null }} />
    </Tabs>
  );
}
