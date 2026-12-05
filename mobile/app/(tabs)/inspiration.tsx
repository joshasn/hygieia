import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, NativeScrollEvent, NativeSyntheticEvent, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { useAuth } from "../../src/lib/auth";
import { SaveSheet } from "../../src/components/SaveSheet";
import { savedPostIds } from "../../src/lib/boards";
import * as ImagePicker from "expo-image-picker";
import { NearMe, PAGE_SIZE, Post, Topic, browsePosts, fetchTopics, recordEvents, searchByImage, searchByText, visualSearchEnabled } from "../../src/lib/inspiration-browse";
import { PH_AREAS, getCurrentPosition } from "../../src/lib/location";
import { c, serif } from "../../src/theme";

/** Pinterest-style discovery of published business portfolio work. Real data only. */
const ratio = (id: string) => [1.25, 1.5, 1.0, 1.35, 1.65][[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 5]; // staggered heights (cover-cropped)

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, marginRight: 8, backgroundColor: on ? c.ink : c.paper, borderWidth: 1, borderColor: on ? c.ink : c.line }}>
      <Text style={{ color: on ? c.ivory : c.ink, fontSize: 13, fontWeight: "500" }}>{label}</Text>
    </Pressable>);
}

function Card({ p, saved, onSave, onPress }: { p: Post; saved: boolean; onSave: () => void; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ marginBottom: 12 }}>
      <View style={{ borderRadius: 16, overflow: "hidden", backgroundColor: c.sand }}>
        <Image source={{ uri: p.image_url }} style={{ width: "100%", aspectRatio: 1 / ratio(p.id) }} resizeMode="cover" />
        {p.media_type === "video" && <Ionicons name="play-circle" size={26} color="#fff" style={{ position: "absolute", top: 8, left: 8 }} />}
        <Pressable onPress={onSave} hitSlop={6} accessibilityLabel={saved ? "Saved. Change boards" : "Save to a board"}
          style={{ position: "absolute", top: 8, right: 8, width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={18} color={saved ? c.clay : c.ink} /></Pressable>
      </View>
      <Text style={{ fontFamily: serif, fontSize: 14, color: c.ink, marginTop: 6 }} numberOfLines={2}>{p.title ?? p.category_name ?? "Style"}</Text>
      <Text style={{ fontSize: 12, color: c.stone }} numberOfLines={1}>{p.business_name}{p.distance_km != null ? ` · within ${p.distance_km} km` : ""}</Text>
    </Pressable>);
}

function Skeleton() {
  return <View style={{ flexDirection: "row", gap: 12 }}>{[0, 1].map((col) => <View key={col} style={{ flex: 1 }}>{[1.4, 1.1, 1.6].map((r, i) => <View key={i} style={{ aspectRatio: 1 / (r + col * 0.15), borderRadius: 16, backgroundColor: c.sand, marginBottom: 12 }} />)}</View>)}</View>;
}

export default function Inspiration() {
  const router = useRouter(); const { session } = useAuth();
  const [saving, setSaving] = useState<string | null>(null); const [saved, setSaved] = useState<Set<string>>(new Set());
  const refreshSaved = useCallback(() => { if (session) savedPostIds().then(setSaved).catch(() => {}); else setSaved(new Set()); }, [session]);
  useEffect(() => { refreshSaved(); }, [refreshSaved]);
  const save = (p: Post) => { if (!session) router.push("/login"); else setSaving(p.id); };
  const [topics, setTopics] = useState<Topic[]>([]);
  const [text, setText] = useState(""); const [q, setQ] = useState("");
  const [top, setTop] = useState<string | null>(null); const [sub, setSub] = useState<string | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true); const [more, setMore] = useState(false); const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const gen = useRef(0); const busy = useRef(false);
  const category = sub ?? top;
  // Visual mode: results ranked by look (photo or described text). null = normal browsing.
  const [visual, setVisual] = useState<{ label: string; posts: Post[] } | null>(null); const [vBusy, setVBusy] = useState(false); const [vErr, setVErr] = useState<string | null>(null);
  // "Near me": the position lives only in this component's memory for the current search. It is never saved.
  const [near, setNear] = useState<(NearMe & { label: string }) | null>(null); const [nearOpen, setNearOpen] = useState(false);
  const [radius, setRadius] = useState(10); const [locBusy, setLocBusy] = useState(false); const [locMsg, setLocMsg] = useState<string | null>(null);
  const lastRun = useRef<{ label: string; f: (n: NearMe | null) => Promise<Post[]> } | null>(null);
  const runVisual = async (label: string, f: (n: NearMe | null) => Promise<Post[]>, n: NearMe | null = near) => {
    lastRun.current = { label, f }; setVBusy(true); setVErr(null);
    try { setVisual({ label, posts: await f(n) }); } catch (e: any) { setVErr(e?.message ?? "Visual search failed."); } finally { setVBusy(false); }
  };
  const applyNear = (n: (NearMe & { label: string }) | null) => {
    setNear(n); setNearOpen(false); setLocMsg(null);
    if (visual && lastRun.current) runVisual(lastRun.current.label, lastRun.current.f, n);
  };
  const useMyLocation = async () => {
    setLocBusy(true); setLocMsg(null);
    const r = await getCurrentPosition(); setLocBusy(false);
    if (!r.ok) { setLocMsg(r.reason === "denied" ? "Location is off for HYGIEIA. Choose a city below instead." : "Couldn't get your location. Choose a city below instead."); return; }
    applyNear({ ...r.pos, radiusKm: radius, label: "you" });
  };
  const changeRadius = (km: number) => { setRadius(km); if (near) applyNear({ ...near, radiusKm: km }); };
  const byPhoto = async (camera: boolean) => {
    if (!session) { router.push("/login"); return; }
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setVErr(camera ? "Allow camera access in Settings to take a photo." : "Allow photo access in Settings to choose a picture."); return; }
    const r = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    runVisual("Similar to your photo", (n) => searchByImage({ uri: a.uri, mimeType: a.mimeType, fileName: a.fileName }, { category, near: n }));
  };
  const clearVisual = () => { setVisual(null); setVErr(null); };

  useEffect(() => { fetchTopics().then(setTopics).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setQ(text), 350); return () => clearTimeout(t); }, [text]); // debounce search

  const load = useCallback(async (reset: boolean, offset: number) => {
    const g = reset ? ++gen.current : gen.current;
    busy.current = true; setErr(null); if (reset) { setLoading(true); setDone(false); } else setMore(true);
    try {
      const rows = await browsePosts({ q, category, offset });
      if (g !== gen.current) return;
      recordEvents(rows.map((r) => r.id), "search_appearance");
      setPosts((prev) => (reset ? rows : [...prev, ...rows])); if (rows.length < PAGE_SIZE) setDone(true);
    } catch (e: any) { if (g === gen.current) setErr(e?.message ?? "Couldn't load inspiration."); }
    finally { if (g === gen.current) { setLoading(false); setMore(false); } busy.current = false; }
  }, [q, category]);
  useEffect(() => { load(true, 0); }, [load]);

  const tops = useMemo(() => topics.filter((t) => !t.parent_id), [topics]);
  const subs = useMemo(() => { const parent = tops.find((t) => t.slug === top); return parent ? topics.filter((t) => t.parent_id === parent.id) : []; }, [topics, tops, top]);
  const shown = visual ? visual.posts : posts;
  const cols = useMemo(() => { const a: Post[] = [], b: Post[] = []; let ha = 0, hb = 0; for (const p of shown) { const h = ratio(p.id); if (ha <= hb) { a.push(p); ha += h; } else { b.push(p); hb += h; } } return [a, b]; }, [shown]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (!visual && !busy.current && !done && !err && !loading && contentOffset.y + layoutMeasurement.height > contentSize.height - 600) load(false, posts.length);
  };
  const open = (p: Post) => router.push({ pathname: "/inspiration/[id]", params: { id: p.id } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView onScroll={onScroll} scrollEventThrottle={200} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(true, 0)} />}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
          <View><Eyebrow>Inspiration</Eyebrow><Display size={34}>Find a look</Display></View>
          <Pressable onPress={() => router.push(session ? "/boards" : "/login")} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
            <Ionicons name="albums-outline" size={16} color={c.ink} /><Text style={{ color: c.ink, fontSize: 13, fontWeight: "500" }}>My boards</Text></Pressable>
        </View>
        <Pressable onPress={() => router.navigate("/studio")} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: c.ink }}>
          <Ionicons name="sparkles-outline" size={20} color={c.ivory} />
          <View style={{ flex: 1 }}><Text style={{ color: c.ivory, fontSize: 15 }}>AI Studio</Text><Text style={{ color: "rgba(250,247,242,0.75)", fontSize: 12 }}>Create your own nail design concepts</Text></View>
          <Ionicons name="chevron-forward" size={18} color={c.ivory} />
        </Pressable>
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 14, paddingHorizontal: 12, marginTop: 14 }}>
          <Ionicons name="search" size={18} color={c.stone} />
          <TextInput value={text} onChangeText={setText} placeholder="Try “pink chrome almond nails”" placeholderTextColor={c.stone} returnKeyType="search" style={{ flex: 1, paddingVertical: 12, paddingHorizontal: 8, color: c.ink }} />
          {!!text && <Pressable onPress={() => setText("")} hitSlop={8}><Ionicons name="close-circle" size={18} color={c.stone} /></Pressable>}
        </View>
        {visualSearchEnabled && (
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Pressable onPress={() => byPhoto(false)} disabled={vBusy} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
              <Ionicons name="image-outline" size={16} color={c.ink} /><Text style={{ color: c.ink, fontSize: 13, fontWeight: "500" }}>Search by photo</Text></Pressable>
            <Pressable onPress={() => byPhoto(true)} disabled={vBusy} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
              <Ionicons name="camera-outline" size={16} color={c.ink} /><Text style={{ color: c.ink, fontSize: 13, fontWeight: "500" }}>Take a photo</Text></Pressable>
          </View>)}
        {visualSearchEnabled && (
          <View style={{ marginTop: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable onPress={() => setNearOpen((o) => !o)} accessibilityLabel="Find this look near me" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: near ? c.ink : c.line, backgroundColor: near ? c.ink : c.paper }}>
                <Ionicons name="location-outline" size={16} color={near ? c.ivory : c.ink} />
                <Text style={{ color: near ? c.ivory : c.ink, fontSize: 13, fontWeight: "500" }}>{near ? `Near ${near.label} · ${near.radiusKm} km` : "Near me"}</Text></Pressable>
              {near && <Pressable onPress={() => applyNear(null)} hitSlop={8}><Text style={{ color: c.clay, fontWeight: "600", fontSize: 13 }}>Clear</Text></Pressable>}
            </View>
            {nearOpen && (
              <View style={{ marginTop: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
                <Text style={{ color: c.ink, fontWeight: "600" }}>Find this look near me</Text>
                <Text style={{ color: c.stone, fontSize: 12, marginTop: 4, lineHeight: 17 }}>Used only for this search and never saved. Only businesses that share their location can appear, and distances are rounded up to whole kilometres.</Text>
                <View style={{ flexDirection: "row", marginTop: 12 }}>{[5, 10, 25].map((km) => <Chip key={km} label={`${km} km`} on={radius === km} onPress={() => changeRadius(km)} />)}</View>
                <View style={{ marginTop: 4 }}><Button title={locBusy ? "Finding you…" : "Use my current location"} onPress={useMyLocation} disabled={locBusy} /></View>
                {locMsg && <Text style={{ color: c.danger ?? c.clay, fontSize: 12, marginTop: 8 }}>{locMsg}</Text>}
                <Text style={{ color: c.stone, fontSize: 12, marginTop: 12, marginBottom: 8 }}>Or choose an area</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                  {PH_AREAS.map((a) => <View key={a.label} style={{ marginBottom: 8 }}><Chip label={a.label} on={near?.label === a.label} onPress={() => applyNear({ lat: a.lat, lng: a.lng, radiusKm: radius, label: a.label })} /></View>)}
                </View>
              </View>)}
          </View>)}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
          <Chip label="All" on={!top} onPress={() => { setTop(null); setSub(null); }} />
          {tops.map((t) => <Chip key={t.id} label={t.name} on={top === t.slug} onPress={() => { setTop(t.slug); setSub(null); }} />)}
        </ScrollView>
        {subs.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
            <Chip label={`All ${tops.find((t) => t.slug === top)?.name ?? ""}`} on={!sub} onPress={() => setSub(null)} />
            {subs.map((t) => <Chip key={t.id} label={t.name} on={sub === t.slug} onPress={() => setSub(t.slug)} />)}
          </ScrollView>)}

        <View style={{ marginTop: 18 }}>
          {vErr && <View style={{ marginBottom: 10 }}><Notice kind="error">{vErr}</Notice></View>}
          {visual && (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <Text style={{ color: c.ink, fontWeight: "600", flex: 1 }}>{visual.label}</Text>
              <Pressable onPress={clearVisual} hitSlop={8}><Text style={{ color: c.clay, fontWeight: "600" }}>Clear</Text></Pressable>
            </View>)}
          {vBusy ? <View style={{ paddingVertical: 40 }}><ActivityIndicator /><Text style={{ color: c.stone, textAlign: "center", marginTop: 10 }}>Finding similar work…</Text></View>
          : visual ? (visual.posts.length === 0 ? <Notice>{near ? `No published work that looks like that within ${near.radiusKm} km yet. Try a larger radius, another area, or clear “Near me”.` : "No published work looks like that yet. Visually similar results are suggestions, not exact matches."}</Notice> : (
            <View style={{ flexDirection: "row", gap: 12 }}>
              {cols.map((col, i) => <View key={i} style={{ flex: 1 }}>{col.map((p) => <Card key={p.id} p={p} saved={saved.has(p.id)} onSave={() => save(p)} onPress={() => open(p)} />)}</View>)}
            </View>))
          : loading ? <Skeleton /> : err ? (
            <View><Notice kind="error">{err}</Notice><Button title="Try again" variant="secondary" onPress={() => load(true, 0)} /></View>
          ) : posts.length === 0 ? (
            <View>
              <Notice>{q || category ? "Nothing published matches that yet. Try a different word or category." : "No inspiration has been published yet. Businesses share their own work here — check back soon."}</Notice>
              {!!q && visualSearchEnabled && <Button title={`Search by look: “${q.slice(0, 30)}”`} onPress={() => session ? runVisual(`Looks like “${q.slice(0, 40)}”`, (n) => searchByText(q, { category, near: n })) : router.push("/login")} />}
              {(q || category) ? <Button title="Clear search and filters" variant="secondary" onPress={() => { setText(""); setTop(null); setSub(null); }} /> : <Button title="Browse businesses" variant="secondary" onPress={() => router.push("/discover")} />}
            </View>
          ) : (
            <View style={{ flexDirection: "row", gap: 12 }}>
              {cols.map((col, i) => <View key={i} style={{ flex: 1 }}>{col.map((p) => <Card key={p.id} p={p} saved={saved.has(p.id)} onSave={() => save(p)} onPress={() => open(p)} />)}</View>)}
            </View>)}
          {more && <ActivityIndicator style={{ marginTop: 12 }} />}
        </View>
      </ScrollView>
      <SaveSheet target={saving ? { postId: saving } : null} onClose={() => setSaving(null)} onChanged={refreshSaved} />
    </SafeAreaView>
  );
}
