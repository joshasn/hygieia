import { Link, useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Image, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { fetchInspiration } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c, serif } from "../../src/theme";

/** Inspiration photos that businesses have published. Real data only — empty until businesses add some. */
export default function Inspiration() {
  const router = useRouter();
  const q = useAsync(fetchInspiration, []);
  const items = q.data ?? [];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <FlatList data={items} keyExtractor={(i) => i.id} numColumns={2} columnWrapperStyle={{ gap: 12 }} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshing={q.loading && !!q.data} onRefresh={q.reload}
        ListHeaderComponent={<View style={{ marginBottom: 14 }}><Eyebrow>Inspiration</Eyebrow><Display size={34}>Find a look</Display>
          <Text style={{ color: c.stone, marginTop: 8, lineHeight: 21 }}>Styles from the businesses on HYGIEIA. Tap one to see who creates it.</Text></View>}
        ListEmptyComponent={q.loading && !q.data ? <ActivityIndicator style={{ marginTop: 40 }} /> :
          <View><Notice>No inspiration has been shared yet. Businesses add their own style galleries — check back soon.</Notice><Button title="Browse businesses" variant="secondary" onPress={() => router.push("/discover")} /></View>}
        renderItem={({ item }) => (
          <Link href={item.business ? { pathname: "/b/[slug]", params: { slug: item.business.slug } } : "/discover"} asChild>
            <Pressable style={{ flex: 1, marginBottom: 14 }}>
              <Image source={{ uri: item.image_url }} style={{ width: "100%", aspectRatio: 3 / 4, backgroundColor: c.sand }} resizeMode="cover" />
              <Text style={{ fontFamily: serif, fontSize: 15, marginTop: 6, color: c.ink }} numberOfLines={1}>{item.style?.name ?? item.caption ?? item.category?.name ?? "Style"}</Text>
              <Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{item.business?.name ?? ""}</Text>
            </Pressable>
          </Link>)}
      />
    </SafeAreaView>
  );
}
