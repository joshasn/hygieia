import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessCard } from "../../src/components/BusinessCard";
import { Display, Eyebrow, Notice } from "../../src/components/ui";
import { CATEGORIES } from "../../src/config/site";
import { SAMPLE_BUSINESSES, minPrice } from "../../src/lib/sample-data";
import { c } from "../../src/theme";

type Sort = "name" | "rating" | "price_asc" | "price_desc";
const SORTS: [Sort, string][] = [["name", "A–Z"], ["rating", "Top rated"], ["price_asc", "Price ↑"], ["price_desc", "Price ↓"]];

export default function Discover() {
  const params = useLocalSearchParams<{ category?: string }>();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | undefined>(params.category);
  const [today, setToday] = useState(false);
  const [sort, setSort] = useState<Sort>("name");

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = SAMPLE_BUSINESSES.filter((b) =>
      (!t || [b.name, b.city, b.tagline, ...b.services.map((s) => s.name)].some((x) => x.toLowerCase().includes(t))) &&
      (!category || b.category === category) && (!today || b.availableToday));
    // Price tier never affects ranking; default order is neutral.
    const by = { name: (a: typeof f[0], b: typeof f[0]) => a.name.localeCompare(b.name), rating: (a: typeof f[0], b: typeof f[0]) => b.rating - a.rating,
      price_asc: (a: typeof f[0], b: typeof f[0]) => minPrice(a) - minPrice(b), price_desc: (a: typeof f[0], b: typeof f[0]) => minPrice(b) - minPrice(a) }[sort];
    return [...f].sort(by);
  }, [q, category, today, sort]);

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : "transparent", marginRight: 8 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <FlatList data={list} keyExtractor={(b) => b.slug} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Eyebrow>Discover</Eyebrow>
            <Display size={36}>Find your artist.</Display>
            <TextInput value={q} onChangeText={setQ} placeholder="Search a business or service" placeholderTextColor="#9a928a"
              style={{ height: 50, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingHorizontal: 14, marginTop: 16 }} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 12, rowGap: 8 }}>
              {chip("All", !category, () => setCategory(undefined))}
              {CATEGORIES.map((x) => chip(x.name, category === x.slug, () => setCategory(x.slug)))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, rowGap: 8 }}>
              {chip("Available today", today, () => setToday(!today))}
              {SORTS.map(([k, l]) => chip(l, sort === k, () => setSort(k)))}
            </View>
            <Notice>UI preview — fictional sample listings, not real or verified businesses.</Notice>
            <Text style={{ color: c.stone, fontSize: 13 }}>{list.length} {list.length === 1 ? "result" : "results"}</Text>
          </View>
        }
        ListEmptyComponent={<Text style={{ color: c.stone, textAlign: "center", paddingVertical: 48 }}>No businesses match. Try widening your search.</Text>}
        renderItem={({ item, index }) => <BusinessCard b={item} seed={index} />}
      />
    </SafeAreaView>
  );
}
