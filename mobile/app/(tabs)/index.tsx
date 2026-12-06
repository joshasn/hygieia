import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, NativeScrollEvent, NativeSyntheticEvent, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, FeedSkeleton, InspirationCard, splitColumns } from "../../src/components/InspirationCard";
import { SaveSheet } from "../../src/components/SaveSheet";
import { HomeSearchResults } from "../../src/components/home/Search";
import { AiStudioPromo, CategoryShortcuts, EmptyNote, HomeHeader, LocationPicker, ProRow, ProSkeleton, SectionError, SectionTitle, useLoad, ProCard } from "../../src/components/home/parts";
import { HOME_CATEGORIES, stylesFor } from "../../src/config/home";
import { useAuth } from "../../src/lib/auth";
import { savedPostIds } from "../../src/lib/boards";
import { clearHomeCache, fetchPopularNear, fetchRecommended, fetchTrending, loadPlace, loadRecent, preferredCategories, savePlace, unreadCount, type HomePlace, type Recent } from "../../src/lib/home";
import { fetchMyStyle, rankByTerms, styleTerms } from "../../src/lib/mystyle";
import { PAGE_SIZE, type Post, recordEvents } from "../../src/lib/inspiration-browse";
import { c, serif } from "../../src/theme";

const firstName = (u: { user_metadata?: Record<string, unknown>; email?: string } | undefined) => {
  const n = (u?.user_metadata?.full_name ?? u?.user_metadata?.name) as string | undefined;
  return n?.trim().split(/\s+/)[0] || null;
};

/** Inspiration-first home: look at beautiful work, then find the artist who did it. Guests can browse everything; saving and notifications need an account. */
export default function Home() {
  const router = useRouter(); const { session } = useAuth(); const uid = session?.user.id ?? null;
  const [text, setText] = useState(""); const [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 350); return () => clearTimeout(t); }, [text]);

  // location (chosen area is remembered; GPS stays in memory)
  const [place, setPlace] = useState<HomePlace | null>(null); const [picking, setPicking] = useState(false);
  useEffect(() => { loadPlace().then((p) => p && setPlace((cur) => cur ?? p)); }, []);
  const pick = (p: { lat: number; lng: number; label: string }, source: "gps" | "manual") => { const hp = { ...p, source }; setPlace(hp); savePlace(hp); setPicking(false); };

  // personalization + small bits of state
  const [terms, setTerms] = useState<string[]>([]); const [preferred, setPreferred] = useState<string[]>([]); const [recent, setRecent] = useState<Recent[]>([]); const [unread, setUnread] = useState(0);
  useFocusEffect(useCallback(() => {
    loadRecent().then(setRecent); (uid ? fetchMyStyle().then((m) => setTerms(styleTerms(m))).catch(() => {}) : setTerms([])); preferredCategories(uid).then(setPreferred).catch(() => {});
    if (uid) unreadCount(uid).then(setUnread).catch(() => {}); else setUnread(0);
  }, [uid]));

  // saving
  const [saving, setSaving] = useState<string | null>(null); const [saved, setSaved] = useState<Set<string>>(new Set());
  const refreshSaved = useCallback(() => { if (uid) savedPostIds().then(setSaved).catch(() => {}); else setSaved(new Set()); }, [uid]);
  useEffect(() => { refreshSaved(); }, [refreshSaved]);
  const onSave = useCallback((p: Post) => { if (!uid) router.push("/login"); else setSaving(p.id); }, [uid, router]);
  const onOpen = useCallback((p: Post) => router.push({ pathname: "/inspiration/[id]", params: { id: p.id } }), [router]);

  // trending feed: category + style filters, paged
  const [cat, setCat] = useState<string | null>(null); const [style, setStyle] = useState<string | null>(null);
  const [posts, setPosts] = useState<Post[]>([]); const [loading, setLoading] = useState(true); const [more, setMore] = useState(false); const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null);
  const gen = useRef(0); const busy = useRef(false);
  const load = useCallback(async (reset: boolean, force = false) => {
    if (busy.current && !reset) return;
    const g = reset ? ++gen.current : gen.current; busy.current = true; setErr(null);
    if (reset) { setLoading(true); setDone(false); } else setMore(true);
    try {
      const offset = reset ? 0 : posts.length;
      const rows = await fetchTrending(cat, style, offset, force);
      if (g !== gen.current) return;
      if (rows.length) recordEvents(rows.map((r) => r.id), "search_appearance");
      setPosts((prev) => (reset ? rows : [...prev, ...rows.filter((r) => !prev.some((x) => x.id === r.id))])); if (rows.length < PAGE_SIZE) setDone(true);
    } catch (e) { if (g === gen.current) setErr((e as Error)?.message ?? "Couldn't load looks."); }
    finally { if (g === gen.current) { setLoading(false); setMore(false); } busy.current = false; }
  }, [cat, style, posts.length]);
  useEffect(() => { load(true); }, [cat, style]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectCat = (slug: string | null) => { setCat(slug); setStyle(null); };

  const rec = useLoad(() => fetchRecommended(preferred, place), [preferred.join(","), place?.label, place?.lat]);
  const near = useLoad(async () => (place ? fetchPopularNear(place) : []), [place?.label, place?.lat, place?.lng]);

  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => { setRefreshing(true); clearHomeCache(); await load(true, true); rec.reload(); near.reload(); setRefreshing(false); };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (!q && !busy.current && !done && !err && !loading && contentOffset.y + layoutMeasurement.height > contentSize.height - 700) load(false);
  };

  // With no style filter picked, looks that mention what the customer chose in My Style come first. Nothing is hidden or added.
  const cols = useMemo(() => splitColumns(style ? posts : rankByTerms(posts, (p) => [p.title, p.style_name, p.category_name, p.parent_category_name, ...p.tags].filter(Boolean).join(" "), terms)), [posts, style, terms]);
  const openCategory = (slug: string) => router.push({ pathname: "/discover", params: { category: slug } });
  const styles = stylesFor(cat);
  const searching = q.length > 1;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView onScroll={onScroll} scrollEventThrottle={200} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.forest} />}>
        <HomeHeader name={firstName(session?.user)} unread={unread} query={text} onQuery={setText} onBell={() => router.push(uid ? "/notifications" : "/login")} />

        {searching ? <HomeSearchResults q={q} saved={saved} onSave={onSave} onOpen={onOpen} onCategory={openCategory} /> : (
          <>
            <View style={{ marginTop: 22 }}>
              <CategoryShortcuts onOpen={openCategory} />
            </View>

            {recent.length > 0 && (
              <View style={{ marginTop: 28 }}>
                <SectionTitle title="Recently viewed" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
                  {recent.map((r) => (
                    <Pressable key={r.id} onPress={() => router.push({ pathname: "/inspiration/[id]", params: { id: r.id } })} accessibilityRole="button" accessibilityLabel={r.title ?? "Recently viewed look"}>
                      <ImageThumb uri={r.image_url} />
                    </Pressable>))}
                </ScrollView>
              </View>)}

            <View style={{ marginTop: 32 }}>
              <SectionTitle eyebrow="Inspiration" title="Trending looks" action="See all" onAction={() => router.push("/inspiration")} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20 }}>
                <Chip label="All" on={!cat} onPress={() => selectCat(null)} />
                {HOME_CATEGORIES.map((x) => <Chip key={x.slug} label={x.name} on={cat === x.slug} onPress={() => selectCat(x.slug)} />)}
              </ScrollView>
              <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, paddingHorizontal: 20, marginTop: 14, marginBottom: 8 }}>EXPLORE BY STYLE</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20 }}>
                {styles.map((s) => <Chip key={s.term} label={s.label} on={style === s.term} onPress={() => setStyle(style === s.term ? null : s.term)} />)}
              </ScrollView>
              <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
                {loading && posts.length === 0 ? <FeedSkeleton /> : err && posts.length === 0 ? <SectionError message={err} onRetry={() => load(true, true)} /> : posts.length === 0 ? (
                  <EmptyNote title={cat || style ? "No looks match yet" : "No looks published yet"} body={cat || style ? "Try another style or category. Businesses publish their own work here." : "Businesses share their real work here. Check back soon, or create your own look in AI Studio."} />
                ) : (
                  <View style={{ flexDirection: "row", gap: 12 }}>
                    {cols.map((col, i) => <View key={i} style={{ flex: 1 }}>{col.map((p) => <InspirationCard key={p.id} p={p} saved={saved.has(p.id)} onSave={onSave} onPress={onOpen} showCategory />)}</View>)}
                  </View>)}
                {more && <ActivityIndicator style={{ marginTop: 8 }} color={c.forest} />}
                {!!err && posts.length > 0 && <Pressable onPress={() => load(false)} style={{ alignItems: "center", padding: 12 }}><Text style={{ color: c.forest, fontWeight: "600" }}>Couldn&apos;t load more. Tap to retry</Text></Pressable>}
              </View>
            </View>

            <View style={{ marginTop: 28 }}>
              <SectionTitle eyebrow={preferred.length ? "For you" : "Curated"} title="Recommended professionals" />
              {rec.loading && !rec.data ? <ProSkeleton /> : rec.error ? <SectionError message={rec.error} onRetry={rec.reload} /> : !rec.data?.length ? <EmptyNote title="No professionals yet" body="Approved businesses will appear here." /> : <ProRow pros={rec.data} showDistance={!!place} />}
            </View>

            <View style={{ marginTop: 32 }}><AiStudioPromo onPress={() => router.navigate("/studio")} /></View>

            <View style={{ marginTop: 32 }}>
              <SectionTitle eyebrow={place ? place.label : "Near you"} title="Popular near you" action={place ? "Change" : undefined} onAction={() => setPicking(true)} />
              {!place ? (
                <View style={{ marginHorizontal: 20, padding: 20, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
                  <Text style={{ fontFamily: serif, fontSize: 18, color: c.ink }}>Find artists around you</Text>
                  <Text style={{ color: c.stone, marginTop: 4, lineHeight: 19 }}>Share your location or choose an area. We only ask when you tap.</Text>
                  <Pressable onPress={() => setPicking(true)} accessibilityRole="button" style={{ marginTop: 14, minHeight: 46, borderRadius: 23, backgroundColor: c.forest, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.ivory, fontWeight: "600" }}>Choose location</Text></Pressable>
                </View>
              ) : near.loading && !near.data ? <ProSkeleton /> : near.error ? <SectionError message={near.error} onRetry={near.reload} /> : !near.data?.length ? (
                <EmptyNote title="No professionals within 25 km" body="Try another area, or browse everyone in Explore." />
              ) : <View style={{ paddingHorizontal: 20, gap: 12 }}>{near.data.map((b, i) => <ProCard key={b.id} b={b} wide showDistance seed={i} />)}</View>}
            </View>
          </>)}
      </ScrollView>
      <LocationPicker visible={picking} onClose={() => setPicking(false)} onPick={pick} />
      <SaveSheet target={saving ? { postId: saving } : null} onClose={() => setSaving(null)} onChanged={refreshSaved} />
    </SafeAreaView>
  );
}

function ImageThumb({ uri }: { uri: string }) { return <Image source={{ uri }} style={{ width: 86, height: 110, borderRadius: 12, backgroundColor: c.sand }} accessibilityIgnoresInvertColors />; }
