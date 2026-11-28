import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BookingCard } from "../../src/components/BookingCard";
import { Chips } from "../../src/components/forms";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { fetchMyBookings, type Booking } from "../../src/lib/data";
import { useAuth } from "../../src/lib/auth";
import { useAsync, useRealtime } from "../../src/lib/hooks";
import { c } from "../../src/theme";

type Filter = "upcoming" | "completed" | "cancelled";
const EMPTY: Record<Filter, string> = {
  upcoming: "No upcoming appointments. Find a professional in Discover and book instantly.",
  completed: "Your completed appointments will appear here.",
  cancelled: "No cancelled bookings.",
};

/** Which tab a booking belongs to. Past bookings that were never marked completed are shown under Completed (history). */
function bucket(b: Booking, now: number): Filter {
  if (b.status === "pending_payment" || b.status === "confirmed") return new Date(b.ends_at).getTime() >= now ? "upcoming" : "completed";
  if (b.status === "completed" || b.status === "no_show") return "completed";
  return "cancelled";                       // cancelled by customer/business, refunded, expired
}

export default function BookingsTab() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const [filter, setFilter] = useState<Filter>("upcoming");
  const q = useAsync(() => (session ? fetchMyBookings(session.user.id) : Promise.resolve([] as Booking[])), [session?.user.id]);
  // live: created, rescheduled, cancelled or completed bookings refresh the list (RLS only delivers this customer's rows)
  useRealtime("appointments", session ? `customer_user_id=eq.${session.user.id}` : undefined, q.reload, `mine-${session?.user.id ?? "anon"}`);

  const now = Date.now();
  const groups = useMemo(() => {
    const g: Record<Filter, Booking[]> = { upcoming: [], completed: [], cancelled: [] };
    (q.data ?? []).forEach((b) => g[bucket(b, now)].push(b));
    g.upcoming.sort((a, b) => a.starts_at.localeCompare(b.starts_at));        // soonest first
    return g;
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = groups[filter];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <FlatList data={list} keyExtractor={(b) => b.id} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshing={q.loading && !!q.data} onRefresh={q.reload}
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Eyebrow>Bookings</Eyebrow>
            <Display size={34}>Your appointments</Display>
            <View style={{ height: 14 }} />
            <Chips options={[{ value: "upcoming", label: `Upcoming${groups.upcoming.length ? ` (${groups.upcoming.length})` : ""}` }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }]}
              value={filter} onChange={(v) => setFilter(v as Filter)} />
          </View>}
        ListEmptyComponent={
          authLoading || (session && q.loading && !q.data) ? <ActivityIndicator style={{ marginTop: 40 }} /> :
          !session ? <View><Notice>Sign in to see and manage your bookings.</Notice><Button title="Sign in" onPress={() => router.push("/login")} /></View> :
          q.data === undefined ? <View><Notice kind="error">We couldn&apos;t load your bookings.</Notice><Button title="Try again" variant="secondary" onPress={q.reload} /></View> :
          <Text style={{ color: c.stone, textAlign: "center", paddingVertical: 40, lineHeight: 21 }}>{EMPTY[filter]}</Text>}
        renderItem={({ item }) => <BookingCard b={item} onPress={() => router.push({ pathname: "/booking/[id]", params: { id: item.id } })} />}
      />
    </SafeAreaView>
  );
}
