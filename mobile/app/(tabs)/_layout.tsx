import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { c } from "../../src/theme";

const icon = (name: keyof typeof Ionicons.glyphMap, focusedName: keyof typeof Ionicons.glyphMap) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => <Ionicons name={focused ? focusedName : name} size={25} color={color as string} />;

/** Customer navigation: Home · Explore (inspiration gallery) · AI Studio · Bookings · Profile. The professionals directory and map (`/discover`) is a route, not a tab. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.forest, tabBarInactiveTintColor: c.stone,
      tabBarStyle: { backgroundColor: c.ivory, borderTopColor: c.line, height: 60 + Math.max(insets.bottom, 6), paddingTop: 6, paddingBottom: Math.max(insets.bottom, 6) },
      tabBarItemStyle: { paddingVertical: 2 }, tabBarLabelStyle: { fontSize: 11, fontWeight: "500", marginTop: 2 }, tabBarAllowFontScaling: false, tabBarHideOnKeyboard: true,
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="explore" options={{ title: "Explore", tabBarIcon: icon("compass-outline", "compass") }} />
      <Tabs.Screen name="studio" options={{ title: "AI Studio", tabBarIcon: icon("sparkles-outline", "sparkles") }} />
      <Tabs.Screen name="bookings" options={{ title: "Bookings", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="account" options={{ title: "Profile", tabBarIcon: icon("person-outline", "person") }} />
      {/* The business directory and map stay reachable from Home categories and matches, just not as a tab. */}
      <Tabs.Screen name="discover" options={{ title: "Professionals", href: null }} />
    </Tabs>
  );
}
