import { useRouter } from "expo-router";
import { memo, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { formatManilaDateTime, formatPHP } from "../config/locale";
import { distanceLabel } from "../lib/location";
import { durationLabel, nextSlot, reasonLabels, type Match } from "../lib/matching";
import { c, serif } from "../theme";
import { Photo } from "./ui";

/** One matched professional: their real work, real services and prices, and why they matched. No guarantees implied. */
export const MatchCard = memo(function MatchCard({ m, post, generation, seed = 0 }: { m: Match; post?: string; generation?: string; seed?: number }) {
  const router = useRouter();
  const [next, setNext] = useState<string | null>(null);
  const first = m.services[0];
  useEffect(() => { let live = true; if (first) nextSlot(m.business_id, first.id).then((t) => live && setNext(t)).catch(() => {}); return () => { live = false; }; }, [m.business_id, first?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const profile = () => router.push({ pathname: "/b/[slug]", params: { slug: m.slug } });
  const book = (serviceId?: string) => router.push({ pathname: "/book/[slug]", params: { slug: m.slug, ...(serviceId ? { service: serviceId } : {}), ...(post ? { post } : {}), ...(generation ? { generation } : {}) } });
  const labels = reasonLabels(m.reasons);
  const dist = distanceLabel(m.distance_km);
  return (
    <View style={{ backgroundColor: c.paper, borderRadius: 18, borderWidth: 1, borderColor: c.line, overflow: "hidden", marginBottom: 16 }}>
      <Pressable onPress={profile} accessibilityRole="button" accessibilityLabel={`${m.name}. View profile`}>
        {m.cover_image_url ? <Image source={{ uri: m.cover_image_url }} style={{ width: "100%", height: 120, backgroundColor: c.sand }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Photo seed={seed} height={90} label="" />}
        <View style={{ padding: 14, paddingBottom: 6 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontFamily: serif, fontSize: 19, color: c.ink, flex: 1, paddingRight: 8 }} numberOfLines={1}>{m.name}{m.is_verified ? "  ✓" : ""}</Text>
            {m.review_count > 0 && <Text style={{ fontSize: 13, color: c.ink }}>★ {m.avg_rating.toFixed(1)} <Text style={{ color: c.stone }}>({m.review_count})</Text></Text>}
          </View>
          <Text style={{ fontSize: 13, color: c.stone, marginTop: 2 }}>{[m.city, dist].filter(Boolean).join(" · ") || "Location not listed"}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
            {labels.map((l) => <Text key={l} style={{ fontSize: 11, color: c.forest, backgroundColor: c.forestSoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, marginRight: 6, marginBottom: 6, overflow: "hidden" }}>{l}</Text>)}
          </View>
        </View>
      </Pressable>
      {m.portfolio.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8, paddingBottom: 10 }}>
          {m.portfolio.map((p) => (
            <Pressable key={p.id} onPress={() => router.push({ pathname: "/inspiration/[id]", params: { id: p.id } })} accessibilityRole="button" accessibilityLabel={p.title ?? "Portfolio work"}>
              <Image source={{ uri: p.image_url }} style={{ width: 84, height: 104, borderRadius: 10, backgroundColor: c.sand }} accessibilityIgnoresInvertColors />
            </Pressable>))}
        </ScrollView>)}
      <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
        {m.services.map((s) => (
          <Pressable key={s.id} onPress={() => book(s.id)} accessibilityRole="button" accessibilityLabel={`Book ${s.name}`} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderTopWidth: 1, borderColor: c.line }}>
            <View style={{ flex: 1 }}><Text style={{ color: c.ink }}>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{durationLabel(s.duration_minutes)}</Text></View>
            <Text style={{ color: c.ink, fontWeight: "600" }}>{formatPHP(s.price_minor)}</Text>
            <Text style={{ color: c.forest, marginLeft: 10, fontWeight: "600" }}>Book</Text>
          </Pressable>))}
        {!!next && <Text style={{ fontSize: 12, color: c.stone, marginTop: 4 }}>Next available for {first.name}: {formatManilaDateTime(next)}</Text>}
        <Pressable onPress={profile} accessibilityRole="button" style={{ marginTop: 10, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.forest, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: c.forest, fontWeight: "600" }}>View profile</Text></Pressable>
      </View>
    </View>);
});
