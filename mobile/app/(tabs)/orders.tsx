import { useFocusEffect, useRouter } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Empty, H1, Muted, PrimaryButton, Problem } from "../../src/components/unifai/parts";
import { formatPHP } from "../../src/config/locale";
import { useAuth } from "../../src/lib/auth";
import { fetchMyOrders, fetchMyQuotes, statusLabel } from "../../src/lib/unifai";
import { useLoad } from "../../src/lib/useUnifai";
import { u } from "../../src/theme";

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Pickup orders and quote requests with their real status. Beauty bookings stay under My Plan and HYGIEIA. */
export default function Orders() {
  const router = useRouter(); const { session, loading: authLoading } = useAuth(); const uid = session?.user.id ?? null;
  const { data, error, loading, reload } = useLoad(async () => (uid ? { orders: await fetchMyOrders(uid), quotes: await fetchMyQuotes(uid) } : null), [uid]);
  useFocusEffect(useCallback(() => { if (uid) void reload(); }, [uid])); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: u.cream }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <H1>Orders</H1>
        {authLoading ? <ActivityIndicator color={u.olive} style={{ marginTop: 24 }} /> : !uid ? (
          <View style={{ marginTop: 16, gap: 12 }}><Muted style={{ fontSize: 15 }}>Sign in to place orders, send quote requests and follow their status.</Muted><PrimaryButton title="Sign in" onPress={() => router.push("/login")} /></View>
        ) : loading && !data ? <ActivityIndicator color={u.olive} style={{ marginTop: 24 }} /> : error ? (
          <View style={{ marginTop: 16, gap: 10 }}><Problem>We couldn&apos;t load your orders. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        ) : (
          <>
            <Text style={{ marginTop: 20, marginBottom: 8, fontWeight: "600", color: u.charcoal }}>Pickup orders</Text>
            {(data?.orders ?? []).length === 0 ? <Empty>No orders yet.</Empty> : data!.orders.map((o) => (
              <Card key={o.id} style={{ marginBottom: 10, gap: 4 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontWeight: "600", color: u.charcoal, flex: 1 }}>{o.business}</Text><Text style={{ color: u.charcoal }}>{formatPHP(o.totalMinor)}</Text></View>
                <Muted>{o.items}</Muted>
                <Muted style={{ fontSize: 12 }}>{statusLabel(o.status)} · placed {when(o.createdAt)}{o.pickupAt ? ` · pickup ${when(o.pickupAt)}` : ""}</Muted>
                <Pressable accessibilityRole="link" accessibilityLabel={`View receipt for order at ${o.business}`} onPress={() => router.push({ pathname: "/receipt/[kind]/[id]", params: { kind: "order", id: o.id } })}><Text style={{ color: u.oliveDark, fontSize: 13, textDecorationLine: "underline", marginTop: 4 }}>View receipt</Text></Pressable>
              </Card>))}
            <Text style={{ marginTop: 20, marginBottom: 8, fontWeight: "600", color: u.charcoal }}>Quote requests</Text>
            {(data?.quotes ?? []).length === 0 ? <Empty>No quote requests yet.</Empty> : data!.quotes.map((q) => (
              <Card key={q.id} style={{ marginBottom: 10, gap: 4 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontWeight: "600", color: u.charcoal, flex: 1 }}>{q.business}</Text><Text style={{ color: u.charcoal }}>{q.quotedMinor != null ? `Quoted ${formatPHP(q.quotedMinor)}` : statusLabel(q.status)}</Text></View>
                <Text numberOfLines={2} style={{ fontSize: 13, color: u.muted }}>{q.details}</Text>
                <Muted style={{ fontSize: 12 }}>{statusLabel(q.status)} · sent {when(q.createdAt)}</Muted>
                <Pressable accessibilityRole="link" accessibilityLabel={`View receipt for quote request to ${q.business}`} onPress={() => router.push({ pathname: "/receipt/[kind]/[id]", params: { kind: "quote", id: q.id } })}><Text style={{ color: u.oliveDark, fontSize: 13, textDecorationLine: "underline", marginTop: 4 }}>View receipt</Text></Pressable>
              </Card>))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
