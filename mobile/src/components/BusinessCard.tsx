import { Link } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { CATEGORIES } from "../config/site";
import { formatPHP } from "../config/locale";
import { minPrice, type SampleBusiness } from "../lib/sample-data";
import { c, serif } from "../theme";
import { Photo } from "./ui";

export function BusinessCard({ b, seed = 0 }: { b: SampleBusiness; seed?: number }) {
  const cat = CATEGORIES.find((x) => x.slug === b.category)?.name;
  return (
    <Link href={{ pathname: "/b/[slug]", params: { slug: b.slug } }} asChild>
      <Pressable style={{ marginBottom: 28 }}>
        <Photo seed={seed} height={260} />
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 12 }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ fontFamily: serif, fontSize: 20, color: c.ink }} numberOfLines={1}>{b.name}</Text>
            <Text style={{ fontSize: 13, color: c.stone }}>{cat} · {b.city}</Text>
          </View>
          <Text style={{ fontSize: 13, color: c.ink }}>★ {b.rating.toFixed(1)} <Text style={{ color: c.stone }}>({b.reviews})</Text></Text>
        </View>
        <Text style={{ fontSize: 13, color: c.stone, marginTop: 4 }}>From {formatPHP(minPrice(b))}{b.availableToday ? "  ·  Available today" : ""}</Text>
        <Text style={{ fontSize: 10, letterSpacing: 1.6, color: c.stone, marginTop: 6 }}>SAMPLE LISTING</Text>
      </Pressable>
    </Link>
  );
}
