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
        <Stack.Screen name="search" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="u/[slug]" options={{ title: "", headerBackTitle: "Back" }} />
        <Stack.Screen name="receipt/[kind]/[id]" options={{ title: "Receipt", headerBackTitle: "Back" }} />
        <Stack.Screen name="b/[slug]" options={{ title: "", headerBackTitle: "Back" }} />
        <Stack.Screen name="book/[slug]" options={{ title: "Book" }} />
        <Stack.Screen name="booking/[id]" options={{ title: "Booking" }} />
        <Stack.Screen name="reschedule/[id]" options={{ title: "Reschedule" }} />
        <Stack.Screen name="w/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="staff-admin/[id]" options={{ title: "Employee management" }} />
        <Stack.Screen name="staff-remove/[id]" options={{ title: "Remove employee" }} />
        <Stack.Screen name="time-off/[id]" options={{ title: "Time off" }} />
        <Stack.Screen name="invite/[id]" options={{ title: "Invitation" }} />
        <Stack.Screen name="apply/[id]" options={{ title: "Business application" }} />
        <Stack.Screen name="application/[id]" options={{ title: "Application" }} />
        <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="workspace/rules/[id]" options={{ title: "Booking rules" }} />
        <Stack.Screen name="workspace/staff/[id]" options={{ title: "Employees" }} />
        <Stack.Screen name="workspace/blocked/[id]" options={{ title: "Blocked dates" }} />
        <Stack.Screen name="workspace/[id]" options={{ title: "Workspace" }} />
        <Stack.Screen name="workspaces" options={{ headerShown: false, presentation: "modal" }} />
        <Stack.Screen name="studio/gallery" options={{ title: "My Gallery" }} />
        <Stack.Screen name="studio/design/[id]" options={{ title: "Design" }} />
        <Stack.Screen name="login" options={{ title: "Sign in", presentation: "modal" }} />
        <Stack.Screen name="forgot-password" options={{ title: "Reset password", presentation: "modal" }} />
        <Stack.Screen name="register" options={{ title: "Create account", presentation: "modal" }} />
      </Stack>
    </AuthProvider>
  );
}
