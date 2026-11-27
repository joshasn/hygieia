import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { fetchWorkspaces, useAuth, type Workspace } from "../../src/lib/auth";
import { supabase } from "../../src/lib/supabase";
import { c } from "../../src/theme";

export default function Account() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [spaces, setSpaces] = useState<Workspace[]>([]);
  const [mode, setMode] = useState<"personal" | string>("personal");

  useEffect(() => { if (session) fetchWorkspaces(session.user.id).then(setSpaces); else setSpaces([]); }, [session]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {loading ? <Text style={{ color: c.stone }}>Loading…</Text> : !session ? (
          <>
            <Eyebrow>Account</Eyebrow>
            <Display size={34}>Sign in to HYGIEIA</Display>
            <Text style={{ color: c.stone, marginVertical: 14, lineHeight: 21 }}>One account for booking and for running your business.</Text>
            <View style={{ gap: 12 }}>
              <Button title="Sign in" onPress={() => router.push("/login")} />
              <Button title="Create account" variant="secondary" onPress={() => router.push("/register")} />
            </View>
          </>
        ) : (
          <>
            <Eyebrow>{mode === "personal" ? "Personal" : "Business workspace"}</Eyebrow>
            <Display size={32}>{session.user.user_metadata?.full_name || "Your account"}</Display>
            <Text style={{ color: c.stone, marginTop: 6 }}>{session.user.email}</Text>

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>SWITCH WORKSPACE</Text>
            {[{ id: "personal", label: "Personal", sub: "Bookings & favorites" }, ...spaces.map((s) => ({ id: s.business.id, label: s.business.name, sub: s.role }))].map((w) => (
              <View key={w.id} style={{ marginBottom: 8 }}>
                <Text onPress={() => setMode(w.id)} style={{ padding: 14, borderWidth: 1, borderColor: mode === w.id ? c.ink : c.line, backgroundColor: c.paper, color: c.ink }}>
                  {w.label}  <Text style={{ color: c.stone, fontSize: 12 }}>{w.sub}</Text>
                </Text>
              </View>
            ))}
            {spaces.length === 0 && <Notice>You don&apos;t manage a business yet. Creating a workspace is available on the web app for now.</Notice>}

            {mode === "personal"
              ? <Notice>No bookings or favorites yet. Booking opens in Phase 2.</Notice>
              : <Notice>Business tools (calendar, customers, staff, AI, analytics) are planned for Phase 2. Access is enforced by the database, not this screen.</Notice>}
            <View style={{ height: 16 }} />
            <Button title="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
