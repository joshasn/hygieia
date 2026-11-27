import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { cancelMyBooking, fetchMyBookings, type MyBooking } from "../../src/lib/data";
import { fetchWorkspaces, useAuth, type Workspace } from "../../src/lib/auth";
import { supabase } from "../../src/lib/supabase";
import { c } from "../../src/theme";

const STATUS: Record<string, string> = { requested: "Awaiting confirmation", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show" };

export default function Account() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const [spaces, setSpaces] = useState<Workspace[]>([]);
  const [bookings, setBookings] = useState<MyBooking[]>([]);

  const load = () => { if (!session) return; fetchWorkspaces(session.user.id).then(setSpaces); fetchMyBookings(session.user.id).then(setBookings); };
  useEffect(() => { if (session) load(); else { setSpaces([]); setBookings([]); } }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  async function cancel(id: string) {
    const { error } = await cancelMyBooking(id);
    if (error) Alert.alert("Couldn't cancel", "Please try again."); else load();
  }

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
            <Eyebrow>Personal</Eyebrow>
            <Display size={32}>{session.user.user_metadata?.full_name || "Your account"}</Display>
            <Text style={{ color: c.stone, marginTop: 6 }}>{session.user.email}</Text>

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>MY BOOKINGS</Text>
            {bookings.length === 0 ? <Notice>No bookings yet. Find a professional in Discover and send a request.</Notice> : bookings.map((b) => (
              <View key={b.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
                <Text>{b.service?.name ?? "Service"} · {b.business?.name ?? "Business"}</Text>
                <Text style={{ color: c.stone, fontSize: 13, marginTop: 2 }}>{formatManilaDateTime(b.starts_at)}{b.service ? ` · ${formatPHP(b.service.price_minor)}` : ""}</Text>
                <Text style={{ fontSize: 12, marginTop: 4, color: b.status === "confirmed" ? c.sage : c.stone }}>{STATUS[b.status] ?? b.status}</Text>
                {(b.status === "requested" || b.status === "confirmed") && new Date(b.starts_at) > new Date() &&
                  <Pressable onPress={() => cancel(b.id)}><Text style={{ marginTop: 8, textDecorationLine: "underline" }}>Cancel</Text></Pressable>}
              </View>))}

            <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>BUSINESS WORKSPACES</Text>
            {spaces.map((w) => (
              <Pressable key={w.business.id} onPress={() => router.push({ pathname: "/workspace/[id]", params: { id: w.business.id } })}
                style={{ padding: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
                <Text>{w.business.name}</Text><Text style={{ color: c.stone, textTransform: "capitalize" }}>{w.role} ›</Text>
              </Pressable>))}
            <Button title="Create a business workspace" variant="secondary" onPress={() => router.push("/workspace/new")} />
            <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>Access to each workspace is enforced by the database, not by this screen.</Text>

            <View style={{ height: 28 }} />
            <Button title="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
