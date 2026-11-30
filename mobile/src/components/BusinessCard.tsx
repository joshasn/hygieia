import { Link } from "expo-router";
import { Image, Pressable, Text, View } from "react-native";
import { distanceLabel } from "../lib/location";
import { CATEGORIES } from "../config/site";
import { formatPHP } from "../config/locale";
import type { Listing } from "../lib/data";
import { c, serif } from "../theme";
import { Photo } from "./ui";

export function BusinessCard({ b, seed = 0, distanceKm, openNow }: { b: Listing; seed?: number; distanceKm?: number | null; openNow?: boolean }) {
  const cat = CATEGORIES.find((x) => x.slug === b.categorySlugs[0])?.name;
  return (
    <Link href={{ pathname: "/b/[slug]", params: { slug: b.slug } }} asChild>
      <Pressable style={{ marginBottom: 28 }}>
        {b.coverUrl ? <Image source={{ uri: b.coverUrl }} style={{ height: 260, width: "100%" }} resizeMode="cover" /> : <Photo seed={seed} height={260} label={b.sample ? "Sample photo" : ""} />}
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 12 }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ fontFamily: serif, fontSize: 20, color: c.ink }} numberOfLines={1}>{b.name}</Text>
            <Text style={{ fontSize: 13, color: c.stone }}>{[cat, b.city].filter(Boolean).join(" · ")}</Text>
          </View>
          {b.reviewCount > 0 && <Text style={{ fontSize: 13, color: c.ink }}>★ {b.rating.toFixed(1)} <Text style={{ color: c.stone }}>({b.reviewCount})</Text></Text>}
        </View>
        {b.minPriceMinor > 0 && <Text style={{ fontSize: 13, color: c.stone, marginTop: 4 }}>From {formatPHP(b.minPriceMinor)}</Text>}
        {(distanceLabel(distanceKm) || openNow) ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{[distanceLabel(distanceKm), openNow ? "Open now" : null].filter(Boolean).join(" · ")}</Text> : null}
        {b.sample && <Text style={{ fontSize: 10, letterSpacing: 1.6, color: c.stone, marginTop: 6 }}>SAMPLE LISTING</Text>}
      </Pressable>
    </Link>
  );
}
