import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Empty, H1, Muted, PrimaryButton, Problem } from "../../src/components/unifai/parts";
import { useAuth } from "../../src/lib/auth";
import { fetchMyPlan, statusLabel, type PlanItem } from "../../src/lib/unifai";
import { useLoad } from "../../src/lib/useUnifai";
import { u } from "../../src/theme";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", weekday: "long", month: "short", day: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
const LABEL = { booking: "Booking", order: "Pickup", quote: "Quote" } as const;

/** My Plan v1: everything coming up in one chronological list, with a warning when two items start within an hour. No reminders yet. */
export default function Plan() {
  const router = useRouter(); const { session, loading: authLoading } = useAuth(); const uid = session?.user.id ?? null;
  const { data, error, loading, reload } = useLoad(async () => (uid ? fetchMyPlan(uid) : null), [uid]);
  useFocusEffect(useCallback(() => { if (uid) void reload(); }, [uid])); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => {
    const m = new Map<string, PlanItem[]>(); for (const i of data ?? []) m.set(day(i.at), [...(m.get(day(i.at)) ?? []), i]); return [...m.entries()];
  }, [data]);
  const clash = (list: PlanItem[], i: number) => list.some((o, j) => j !== i && Math.abs(new Date(o.at).getTime() - new Date(list[i].at).getTime()) < 3600_000);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: u.cream }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <H1>My Plan</H1>
        <Muted style={{ marginTop: 6 }}>Your upcoming bookings, pickups and dated requests, in order.</Muted>
        {authLoading ? <ActivityIndicator color={u.olive} style={{ marginTop: 24 }} /> : !uid ? (
          <View style={{ marginTop: 16, gap: 12 }}><Muted style={{ fontSize: 15 }}>Sign in to see your plan.</Muted><PrimaryButton title="Sign in" onPress={() => router.push("/login")} /></View>
        ) : loading && !data ? <ActivityIndicator color={u.olive} style={{ marginTop: 24 }} /> : error ? (
          <View style={{ marginTop: 16, gap: 10 }}><Problem>We couldn&apos;t load your plan. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        ) : groups.length === 0 ? <Empty>Nothing planned. Book a service or order for pickup and it will show here.</Empty> : groups.map(([d, list]) => (
          <View key={d} style={{ marginTop: 20 }}>
            <Text style={{ fontWeight: "600", color: u.charcoal, marginBottom: 8 }}>{d}</Text>
            {list.map((it, i) => (
              <Pressable key={it.key} disabled={!it.href} onPress={() => it.href && router.push(it.href as never)}>
                <Card style={{ marginBottom: 8, gap: 3 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ color: u.charcoal, fontWeight: "600" }}>{time(it.at)} · {LABEL[it.kind]}</Text><Text style={{ fontSize: 12, color: u.muted }}>{statusLabel(it.status)}</Text></View>
                  <Text numberOfLines={2} style={{ color: u.charcoal, fontSize: 14 }}>{it.title}</Text>
                  <Muted>{it.business}</Muted>
                  {clash(list, i) && <Text style={{ fontSize: 12, color: u.danger, marginTop: 2 }}>Close to another plan on this day</Text>}
                </Card>
              </Pressable>))}
          </View>))}
      </ScrollView>
    </SafeAreaView>
  );
}
