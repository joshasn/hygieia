import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CategoryTile, Empty, H1, ListingCard, Muted, Problem, Wordmark } from "../../src/components/unifai/parts";
import { fetchUListings, VERTICALS } from "../../src/lib/unifai";
import { useLoad } from "../../src/lib/useUnifai";
import { serif, u } from "../../src/theme";

/** UNIFAI home: categories (Beauty is the HYGIEIA vertical) and featured businesses. Guests can browse everything. */
export default function UnifaiHome() {
  const router = useRouter();
  const { data, error, loading, reload } = useLoad(() => fetchUListings(), []);
  const count = (id: string) => (data ?? []).filter((b) => b.vertical === id).length;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: u.cream }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={reload} tintColor={u.olive} />}>
        <Wordmark />
        <View style={{ marginTop: 22 }}><H1>Everything local, in one place.</H1></View>
        <Muted style={{ marginTop: 8, fontSize: 15, lineHeight: 21 }}>Book beauty appointments, order from cafés, shop local and hire trusted services.</Muted>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 20 }}>
          {VERTICALS.map((v) => <CategoryTile key={v.id} id={v.id} count={data ? count(v.id) : undefined} onPress={() => router.push({ pathname: "/browse", params: { vertical: v.id } })} />)}
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push("/hygieia")} style={{ marginTop: 16 }}>
          <Text style={{ color: u.oliveDark, fontSize: 13, textDecorationLine: "underline" }}>Explore beauty inspiration and AI Studio with HYGIEIA</Text>
        </Pressable>
        <Text style={{ fontFamily: serif, fontSize: 22, color: u.charcoal, marginTop: 28, marginBottom: 12 }}>Featured</Text>
        {loading && !data ? <ActivityIndicator color={u.olive} style={{ marginVertical: 24 }} /> : error ? (
          <View style={{ gap: 10 }}><Problem>We couldn&apos;t load businesses. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        ) : (data ?? []).length === 0 ? <Empty>No businesses yet.</Empty> : (data ?? []).map((b) => <ListingCard key={b.id} b={b} />)}
      </ScrollView>
    </SafeAreaView>
  );
}
