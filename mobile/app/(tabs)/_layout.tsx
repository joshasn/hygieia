import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { c } from "../../src/theme";

const icon = (name: keyof typeof Ionicons.glyphMap, focusedName: keyof typeof Ionicons.glyphMap) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => <Ionicons name={focused ? focusedName : name} size={25} color={color as string} />;

/** Customer navigation: Home · Discover · Inspiration · AI Studio · Bookings · Account */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.stone,
      tabBarStyle: { backgroundColor: c.ivory, borderTopColor: c.line, height: 60 + Math.max(insets.bottom, 6), paddingTop: 6, paddingBottom: Math.max(insets.bottom, 6) },
      tabBarItemStyle: { paddingVertical: 2 }, tabBarLabelStyle: { fontSize: 11, fontWeight: "500", marginTop: 2 }, tabBarAllowFontScaling: false, tabBarHideOnKeyboard: true,
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: icon("search-outline", "search") }} />
      <Tabs.Screen name="inspiration" options={{ title: "Inspiration", tabBarIcon: icon("images-outline", "images") }} />
      <Tabs.Screen name="studio" options={{ title: "AI Studio", tabBarIcon: icon("sparkles-outline", "sparkles") }} />
      <Tabs.Screen name="bookings" options={{ title: "Bookings", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon("person-outline", "person") }} />
    </Tabs>
  );
}
