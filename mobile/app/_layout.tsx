import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../src/lib/auth";
import { c } from "../src/theme";

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: c.ivory }, headerShadowVisible: false, headerTintColor: c.ink, contentStyle: { backgroundColor: c.ivory } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="b/[slug]" options={{ title: "", headerBackTitle: "Back" }} />
        <Stack.Screen name="book/[slug]" options={{ title: "Book" }} />
        <Stack.Screen name="workspace/new" options={{ title: "New workspace" }} />
        <Stack.Screen name="workspace/[id]" options={{ title: "Workspace" }} />
        <Stack.Screen name="login" options={{ title: "Sign in", presentation: "modal" }} />
        <Stack.Screen name="register" options={{ title: "Create account", presentation: "modal" }} />
      </Stack>
    </AuthProvider>
  );
}
