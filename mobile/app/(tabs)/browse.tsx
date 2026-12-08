import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, Empty, H1, ListingCard, Problem } from "../../src/components/unifai/parts";
import { fetchUListings, VERTICALS, type Vertical } from "../../src/lib/unifai";
import { useLoad } from "../../src/lib/useUnifai";
import { u } from "../../src/theme";

/** Discover: search by name, filter by category. */
export default function Browse() {
  const params = useLocalSearchParams<{ vertical?: string }>();
  const [picked, setPicked] = useState<Vertical | null | undefined>(undefined);
  const vertical = picked !== undefined ? picked : (VERTICALS.find((v) => v.id === params.vertical)?.id ?? null);
  const [q, setQ] = useState("");
  const { data, error, loading, reload } = useLoad(() => fetchUListings(vertical), [vertical]);
  const shown = useMemo(() => (data ?? []).filter((b) => !q.trim() || `${b.name} ${b.tagline ?? ""} ${b.description ?? ""} ${b.city ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: u.cream }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <H1>Discover</H1>
        <TextInput value={q} onChangeText={setQ} placeholder="Search businesses" placeholderTextColor={u.muted} accessibilityLabel="Search businesses" returnKeyType="search"
          style={{ marginTop: 14, height: 46, borderRadius: 12, borderWidth: 1, borderColor: u.edge, backgroundColor: u.card, paddingHorizontal: 14, fontSize: 15, color: u.charcoal }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 14 }}>
          <Chip label="All" on={vertical === null} onPress={() => setPicked(null)} />
          {VERTICALS.map((v) => <Chip key={v.id} label={v.name} on={vertical === v.id} onPress={() => setPicked(v.id)} />)}
        </ScrollView>
        {loading && !data ? <ActivityIndicator color={u.olive} style={{ marginVertical: 24 }} /> : error ? (
          <View style={{ gap: 10 }}><Problem>We couldn&apos;t load businesses. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        ) : shown.length === 0 ? <Empty>{q.trim() ? "No businesses match your search." : "No businesses listed here yet."}</Empty> : shown.map((b) => <ListingCard key={b.id} b={b} />)}
      </ScrollView>
    </SafeAreaView>
  );
}
