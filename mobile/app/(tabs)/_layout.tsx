import { Tabs } from "expo-router";
import { ColorValue, Text } from "react-native";
import { c } from "../../src/theme";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.stone,
      tabBarStyle: { backgroundColor: c.ivory, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 11, letterSpacing: 0.6 },
    }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("◐") }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: icon("⌕") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon("○") }} />
    </Tabs>
  );
}
