import { Ionicons } from "@expo/vector-icons";
import { memo } from "react";
import { Image, Pressable, Text, View } from "react-native";
import type { Post } from "../lib/inspiration-browse";
import { c, serif } from "../theme";

/** Staggered, cover-cropped heights for the masonry feed. Stable per post so cards never jump while scrolling. */
export const ratio = (id: string) => [1.25, 1.5, 1.0, 1.35, 1.65][[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 5];

/** Splits posts into two columns, always adding to the shorter one. */
export function splitColumns<T extends { id: string }>(items: T[]): [T[], T[]] {
  const a: T[] = [], b: T[] = []; let ha = 0, hb = 0;
  for (const p of items) { const h = ratio(p.id); if (ha <= hb) { a.push(p); ha += h; } else { b.push(p); hb += h; } }
  return [a, b];
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ paddingHorizontal: 14, minHeight: 38, justifyContent: "center", borderRadius: 999, marginRight: 8, backgroundColor: on ? c.ink : c.paper, borderWidth: 1, borderColor: on ? c.ink : c.line }}>
      <Text style={{ color: on ? c.ivory : c.ink, fontSize: 13, fontWeight: "500" }}>{label}</Text>
    </Pressable>);
}

/** One published portfolio post: image, style title, category, business, and a save action. */
export const InspirationCard = memo(function InspirationCard({ p, saved, onSave, onPress, showCategory }: { p: Post; saved: boolean; onSave: (p: Post) => void; onPress: (p: Post) => void; showCategory?: boolean }) {
  return (
    <Pressable onPress={() => onPress(p)} accessibilityRole="button" accessibilityLabel={`${p.title ?? p.category_name ?? "Style"} by ${p.business_name}`} style={{ marginBottom: 14 }}>
      <View style={{ borderRadius: 16, overflow: "hidden", backgroundColor: c.sand, shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 }}>
        <Image source={{ uri: p.image_url }} style={{ width: "100%", aspectRatio: 1 / ratio(p.id) }} resizeMode="cover" accessibilityIgnoresInvertColors />
        {p.media_type === "video" && <Ionicons name="play-circle" size={26} color="#fff" style={{ position: "absolute", top: 8, left: 8 }} />}
        <Pressable onPress={() => onSave(p)} hitSlop={8} accessibilityRole="button" accessibilityLabel={saved ? "Saved. Change boards" : "Save to a board"}
          style={{ position: "absolute", top: 8, right: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={saved ? "heart" : "heart-outline"} size={19} color={saved ? c.clay : c.ink} /></Pressable>
      </View>
      {showCategory && !!p.category_name && <Text style={{ fontSize: 10, letterSpacing: 1.4, color: c.gold, marginTop: 8 }}>{(p.parent_category_name ?? p.category_name).toUpperCase()}</Text>}
      <Text style={{ fontFamily: serif, fontSize: 14, color: c.ink, marginTop: showCategory ? 2 : 6 }} numberOfLines={2}>{p.title ?? p.category_name ?? "Style"}</Text>
      <Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{p.business_name}{p.distance_km != null ? ` · within ${p.distance_km} km` : ""}</Text>
    </Pressable>);
});

export function FeedSkeleton() {
  return <View style={{ flexDirection: "row", gap: 12 }}>{[0, 1].map((col) => <View key={col} style={{ flex: 1 }}>{[1.4, 1.1, 1.6].map((r, i) => <View key={i} style={{ aspectRatio: 1 / (r + col * 0.15), borderRadius: 16, backgroundColor: c.sand, marginBottom: 14 }} />)}</View>)}</View>;
}
