import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessCard } from "../../src/components/BusinessCard";
import { Display, Eyebrow, Notice } from "../../src/components/ui";
import { CATEGORIES } from "../../src/config/site";
import { fetchListings, type Listing } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

type Sort = "name" | "rating" | "price_asc" | "price_desc";
const SORTS: [Sort, string][] = [["name", "A–Z"], ["rating", "Top rated"], ["price_asc", "Price ↑"], ["price_desc", "Price ↓"]];

export default function Discover() {
  const params = useLocalSearchParams<{ category?: string }>();
  const { data, loading, reload } = useAsync(fetchListings, []);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | undefined>(params.category);
  const [sort, setSort] = useState<Sort>("name");

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = (data?.items ?? []).filter((b) =>
      (!t || [b.name, b.city ?? "", b.tagline ?? ""].some((x) => x.toLowerCase().includes(t))) && (!category || b.categorySlugs.includes(category)));
    // Price never affects ranking by default; the neutral order is alphabetical.
    const by: Record<Sort, (a: Listing, b: Listing) => number> = {
      name: (a, b) => a.name.localeCompare(b.name), rating: (a, b) => b.rating - a.rating,
      price_asc: (a, b) => a.minPriceMinor - b.minPriceMinor, price_desc: (a, b) => b.minPriceMinor - a.minPriceMinor };
    return [...f].sort(by[sort]);
  }, [data, q, category, sort]);

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : "transparent", marginRight: 8 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <FlatList data={list} keyExtractor={(b) => b.id} contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled"
        refreshing={loading} onRefresh={reload}
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Eyebrow>Discover</Eyebrow>
            <Display size={36}>Find your artist.</Display>
            <TextInput value={q} onChangeText={setQ} placeholder="Search a business" placeholderTextColor="#9a928a"
              style={{ height: 50, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingHorizontal: 14, marginTop: 16 }} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 12, rowGap: 8 }}>
              {chip("All", !category, () => setCategory(undefined))}
              {CATEGORIES.map((x) => chip(x.name, category === x.slug, () => setCategory(x.slug)))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, rowGap: 8 }}>{SORTS.map(([k, l]) => chip(l, sort === k, () => setSort(k)))}</View>
            {data?.source === "sample" && <Notice>Showing fictional sample listings — the database isn&apos;t set up yet. These can&apos;t be booked.</Notice>}
            {data?.error && <Notice kind="error">Couldn&apos;t load businesses: {data.error}</Notice>}
            {!loading && <Text style={{ color: c.stone, fontSize: 13, marginTop: 8 }}>{list.length} {list.length === 1 ? "result" : "results"}</Text>}
          </View>
        }
        ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : <Text style={{ color: c.stone, textAlign: "center", paddingVertical: 48, lineHeight: 21 }}>
          {data?.source === "live" && (data.items.length === 0) ? "No businesses are published yet. Be the first — create a business workspace from the Account tab." : "No businesses match. Try widening your search."}</Text>}
        renderItem={({ item, index }) => <BusinessCard b={item} seed={index} />}
      />
    </SafeAreaView>
  );
}
