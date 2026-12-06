import { View, Text, Pressable } from "react-native";
import { matchCategory } from "../../config/home";
import { DEFAULT_FILTERS, fetchNearby } from "../../lib/discovery";
import { browsePosts } from "../../lib/inspiration-browse";
import { c } from "../../theme";
import { FeedSkeleton, InspirationCard, splitColumns } from "../InspirationCard";
import type { Post } from "../../lib/inspiration-browse";
import { EmptyNote, ProCard, SectionError, SectionTitle, useLoad } from "./parts";

/**
 * One search box, three real sources: published looks (styles, services, professionals, categories, businesses),
 * businesses (name, area, tagline) and the category shortcuts. Nothing here is invented.
 */
export function HomeSearchResults({ q, saved, onSave, onOpen, onCategory }: { q: string; saved: Set<string>; onSave: (p: Post) => void; onOpen: (p: Post) => void; onCategory: (slug: string) => void }) {
  const looks = useLoad(() => browsePosts({ q, limit: 12 }), [q]);
  const biz = useLoad(async () => (await fetchNearby({ ...DEFAULT_FILTERS, q }, { limit: 8 })).items.map((b) => ({ ...b, services: [] as string[] })), [q]);
  const cat = matchCategory(q);
  const [a, b] = splitColumns(looks.data ?? []);
  const nothing = !looks.loading && !biz.loading && !looks.error && !biz.error && !(looks.data?.length) && !(biz.data?.length);
  return (
    <View style={{ paddingTop: 8 }}>
      {cat && (
        <Pressable onPress={() => onCategory(cat.slug)} accessibilityRole="button" style={{ marginHorizontal: 20, marginBottom: 16, padding: 14, borderRadius: 14, backgroundColor: c.forestSoft, flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: c.forest, fontWeight: "600" }}>Browse all {cat.name} professionals</Text><Text style={{ color: c.forest }}>→</Text>
        </Pressable>)}
      {nothing && <EmptyNote title="Nothing found" body={`No published looks or businesses match “${q}”. Try a style, a service or a city.`} />}
      {(biz.loading || !!biz.data?.length || biz.error) && (
        <View style={{ marginBottom: 20 }}>
          <SectionTitle title="Professionals" />
          {biz.error ? <SectionError message={biz.error} onRetry={biz.reload} /> : biz.loading ? <Text style={{ color: c.stone, paddingHorizontal: 20 }}>Searching…</Text> : (
            <View style={{ paddingHorizontal: 20, gap: 12 }}>{biz.data!.map((x, i) => <ProCard key={x.id} b={x} wide seed={i} />)}</View>)}
        </View>)}
      {(looks.loading || !!looks.data?.length || looks.error) && (
        <View>
          <SectionTitle title="Looks" />
          <View style={{ paddingHorizontal: 20 }}>
            {looks.error ? <SectionError message={looks.error} onRetry={looks.reload} /> : looks.loading ? <FeedSkeleton /> : (
              <View style={{ flexDirection: "row", gap: 12 }}>
                {[a, b].map((col, i) => <View key={i} style={{ flex: 1 }}>{col.map((p) => <InspirationCard key={p.id} p={p} saved={saved.has(p.id)} onSave={onSave} onPress={onOpen} showCategory />)}</View>)}
              </View>)}
          </View>
        </View>)}
    </View>);
}
