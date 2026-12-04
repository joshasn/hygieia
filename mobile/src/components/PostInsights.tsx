import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { Card, Loading, Notice, SectionLabel, sp } from "./biz";
import { useAsync } from "../lib/hooks";
import { fetchPostAnalytics } from "../lib/inspiration-browse";
import { c } from "../theme";

const WINDOWS = [7, 30, 90];

/** Per-post engagement for the chosen window. Numbers come straight from recorded events, board saves and real bookings; signed-out browsing isn't recorded, so they are a lower bound. */
export function PostInsights({ businessId }: { businessId: string }) {
  const [days, setDays] = useState(30);
  const q = useAsync(() => fetchPostAnalytics(businessId, days), [businessId, days]);
  const rows = (q.data ?? []).filter((r) => r.status === "published" || r.views + r.saves + r.bookings_started > 0);
  const sum = (k: "views" | "saves" | "bookings_started" | "bookings_confirmed") => rows.reduce((n, r) => n + r[k], 0);
  return (
    <View style={{ marginTop: sp.lg }}>
      <SectionLabel>Insights</SectionLabel>
      <View style={{ flexDirection: "row", gap: sp.sm, marginBottom: sp.sm }}>
        {WINDOWS.map((d) => (
          <Pressable key={d} onPress={() => setDays(d)} style={{ paddingHorizontal: 12, minHeight: 32, justifyContent: "center", borderWidth: 1, borderColor: days === d ? c.ink : c.line, backgroundColor: days === d ? c.ink : "transparent" }}>
            <Text style={{ fontSize: 12, color: days === d ? c.ivory : c.ink }}>{d} days</Text></Pressable>))}
      </View>
      {q.loading && !q.data ? <Loading /> : rows.length === 0 ? <Notice>No activity yet. Numbers appear once customers view, save or book from your posts.</Notice> : (
        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: sp.md }}>
            {([["Views", sum("views")], ["Saves", sum("saves")], ["Bookings started", sum("bookings_started")], ["Confirmed", sum("bookings_confirmed")]] as [string, number][]).map(([k, v]) => (
              <View key={k} style={{ alignItems: "center", flex: 1 }}><Text style={{ fontSize: 20, color: c.ink }}>{v}</Text><Text style={{ fontSize: 10, color: c.stone, textAlign: "center" }}>{k}</Text></View>))}
          </View>
          {rows.map((r) => (
            <View key={r.post_id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderTopWidth: 1, borderColor: c.line }}>
              <Image source={{ uri: r.image_url }} style={{ width: 40, height: 50, backgroundColor: c.sand }} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text numberOfLines={1} style={{ color: c.ink }}>{r.title ?? "Untitled"}</Text>
                <Text style={{ fontSize: 11, color: c.stone, marginTop: 2 }}>
                  {r.views} views ({r.unique_viewers} people) · {r.saves} saves · {r.search_appearances} in search · {r.service_clicks} service taps · {r.profile_clicks} profile taps · {r.bookings_started} booked, {r.bookings_confirmed} confirmed
                </Text>
              </View>
            </View>))}
        </Card>)}
      <Text style={{ fontSize: 11, color: c.stone, marginTop: sp.sm, lineHeight: 16 }}>Counts people who were signed in. Bookings count only when a customer attached your post to a real booking.</Text>
    </View>);
}
