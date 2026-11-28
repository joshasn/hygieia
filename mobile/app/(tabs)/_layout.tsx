import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { ColorValue } from "react-native";
import { c } from "../../src/theme";

const icon = (name: keyof typeof Ionicons.glyphMap, focusedName: keyof typeof Ionicons.glyphMap) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => <Ionicons name={focused ? focusedName : name} size={22} color={color as string} />;

/** Customer navigation: Home · Discover · Inspiration · Bookings · Account */
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.stone,
      tabBarStyle: { backgroundColor: c.ivory, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 11, letterSpacing: 0.4 },
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: icon("search-outline", "search") }} />
      <Tabs.Screen name="inspiration" options={{ title: "Inspiration", tabBarIcon: icon("images-outline", "images") }} />
      <Tabs.Screen name="bookings" options={{ title: "Bookings", tabBarIcon: icon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon("person-outline", "person") }} />
    </Tabs>
  );
}
