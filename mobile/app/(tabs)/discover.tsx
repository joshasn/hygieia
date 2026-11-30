import { useLocalSearchParams } from "expo-router";
import { List, LocateFixed, Map as MapIcon, MapPin, SlidersHorizontal, X } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessCard } from "../../src/components/BusinessCard";
import { BusinessMap } from "../../src/components/BusinessMap";
import { FilterSheet, LocationSheet } from "../../src/components/DiscoverSheets";
import { Display, Eyebrow, Notice } from "../../src/components/ui";
import { CATEGORIES } from "../../src/config/site";
import { useAuth } from "../../src/lib/auth";
import { DEFAULT_FILTERS, activeFilterCount, fetchNearby, type Filters, type NearbyItem, type SortKey } from "../../src/lib/discovery";
import { c } from "../../src/theme";

const PAGE = 20;
const SORTS: [SortKey, string][] = [["distance", "Nearest"], ["name", "A to Z"], ["rating", "Top rated"], ["price_asc", "Price low"], ["price_desc", "Price high"]];

export default function Discover() {
  const params = useLocalSearchParams<{ category?: string }>();
  const { session } = useAuth();
  const [view, setView] = useState<"list" | "map">("list");
  const [f, setF] = useState<Filters>({ ...DEFAULT_FILTERS, category: params.category });
  const [q, setQ] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [showLoc, setShowLoc] = useState(false);
  const [items, setItems] = useState<NearbyItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const update = (p: Partial<Filters>) => setF((cur) => ({ ...cur, ...p }));

  // Debounce typing into the shared search filter
  useEffect(() => { const t = setTimeout(() => update({ q }), 300); return () => clearTimeout(t); }, [q]);
  // Choosing a location makes "nearest" the natural order; clearing it goes back to A to Z.
  const setCenter = (p: { lat: number; lng: number; label: string }, source: "gps" | "manual") => setF((cur) => ({ ...cur, center: { ...p, source }, sort: cur.sort === "name" ? "distance" : cur.sort }));
  const clearCenter = () => setF((cur) => ({ ...cur, center: null, radiusKm: null, sort: cur.sort === "distance" ? "name" : cur.sort }));

  const filterKey = JSON.stringify(f);
  const loadFirst = useCallback(async () => {
    setLoading(true); setErr(undefined);
    const r = await fetchNearby(f, { limit: PAGE, offset: 0 });
    setLoading(false);
    setItems(r.items); setTotal(r.total);
    setNotice(r.error === "not_migrated" ? "Distance, price, rating and availability filters switch on once the latest database update is applied." : r.error === "sign_in_required" ? "Sign in to filter by availability." : undefined);
    if (r.error === "unavailable") setErr(r.message ?? "Couldn't load businesses.");
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view === "list") loadFirst(); }, [loadFirst, view]);

  async function loadMore() {
    if (more || loading || items.length >= total) return;
    setMore(true);
    const r = await fetchNearby(f, { limit: PAGE, offset: items.length });
    setMore(false);
    if (!r.error) setItems((cur) => [...cur, ...r.items.filter((n) => !cur.some((x) => x.id === n.id))]);
  }

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ paddingHorizontal: 14, height: 38, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : "transparent", marginRight: 8, borderRadius: 6 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
    </Pressable>);
  const n = activeFilterCount(f);

  const controls = (
    <View>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Search a business or area" placeholderTextColor="#9a928a" style={{ flex: 1, height: 48, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingHorizontal: 14, borderRadius: 6 }} />
        <Pressable onPress={() => setShowFilters(true)} accessibilityRole="button" accessibilityLabel={`Filters${n ? `, ${n} active` : ""}`} style={{ width: 48, height: 48, borderWidth: 1, borderColor: n ? c.ink : c.line, backgroundColor: c.paper, alignItems: "center", justifyContent: "center", borderRadius: 6 }}>
          <SlidersHorizontal size={20} color={c.ink} strokeWidth={1.75} />
          {n > 0 ? <View style={{ position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.ivory, fontSize: 11, fontWeight: "700" }}>{n}</Text></View> : null}
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
        <Pressable onPress={() => setShowLoc(true)} accessibilityRole="button" accessibilityLabel={f.center ? `Location: ${f.center.label}. Change` : "Set location"} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 6 }}>
          {f.center?.source === "gps" ? <LocateFixed size={16} color={c.ink} strokeWidth={1.75} /> : <MapPin size={16} color={c.ink} strokeWidth={1.75} />}
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: c.ink }}>{f.center ? f.center.label : "Near me or choose an area"}</Text>
          {f.center ? <Pressable onPress={clearCenter} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear location"><X size={16} color={c.stone} strokeWidth={1.75} /></Pressable> : null}
        </Pressable>
        <View style={{ flexDirection: "row", borderWidth: 1, borderColor: c.line, borderRadius: 6, overflow: "hidden" }}>
          {([["list", List, "List view"], ["map", MapIcon, "Map view"]] as const).map(([k, Ic, label]) => (
            <Pressable key={k} onPress={() => setView(k)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: view === k }} style={{ width: 48, alignItems: "center", justifyContent: "center", backgroundColor: view === k ? c.ink : c.paper }}>
              <Ic size={20} color={view === k ? c.ivory : c.ink} strokeWidth={1.75} /></Pressable>))}
        </View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10, rowGap: 8 }}>
        {chip("All", !f.category, () => update({ category: undefined }))}
        {CATEGORIES.map((x) => chip(x.name, f.category === x.slug, () => update({ category: x.slug })))}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      {view === "list" ? (
        <FlatList data={items} keyExtractor={(b) => b.id} contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled"
          refreshing={loading} onRefresh={loadFirst} onEndReached={loadMore} onEndReachedThreshold={0.6}
          ListHeaderComponent={
            <View style={{ marginBottom: 12 }}>
              <Eyebrow>Discover</Eyebrow><Display size={36}>Find your artist.</Display>
              {controls}
              <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, rowGap: 8 }}>{SORTS.filter(([k]) => k !== "distance" || f.center).map(([k, l]) => chip(l, f.sort === k, () => update({ sort: k })))}</View>
              {notice ? <Notice>{notice}</Notice> : null}
              {err ? <Notice kind="error">Couldn&apos;t load businesses: {err}</Notice> : null}
              {!loading && !err ? <Text style={{ color: c.stone, fontSize: 13, marginTop: 8 }}>{total} {total === 1 ? "result" : "results"}{f.center ? ` near ${f.center.label}` : ""}</Text> : null}
            </View>}
          ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : <Text style={{ color: c.stone, textAlign: "center", paddingVertical: 48, lineHeight: 21 }}>{n || f.q || f.center ? "No businesses match. Try widening your filters or search." : "No businesses are published yet."}</Text>}
          ListFooterComponent={more ? <ActivityIndicator style={{ marginVertical: 16 }} /> : undefined}
          renderItem={({ item, index }) => <BusinessCard b={item} seed={index} distanceKm={item.distanceKm} openNow={item.openNow} />}
        />
      ) : (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>{controls}</View>
          <BusinessMap filters={f} onLocate={(p) => setCenter({ ...p, label: "Near me" }, "gps")}
            onLocationDenied={() => Alert.alert("Location is off", "You can still explore the map, search a place, or pick a city.", [{ text: "Choose an area", onPress: () => setShowLoc(true) }, { text: "OK" }])} />
        </View>
      )}
      {showFilters ? <FilterSheet f={f} onChange={setF} onClose={() => setShowFilters(false)} signedIn={!!session} /> : null}
      {showLoc ? <LocationSheet hasCenter={!!f.center} onPick={setCenter} onClear={clearCenter} onClose={() => setShowLoc(false)} /> : null}
    </SafeAreaView>
  );
}
