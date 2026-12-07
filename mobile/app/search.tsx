import type React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, FeedSkeleton, InspirationCard, splitColumns } from "../src/components/InspirationCard";
import { SaveSheet } from "../src/components/SaveSheet";
import { EmptyNote, LocationPicker, ProCard, SectionError, SectionTitle, useLoad } from "../src/components/home/parts";
import { HOME_CATEGORIES } from "../src/config/home";
import { formatPHP } from "../src/config/locale";
import { PRICE_BANDS, type PriceBand } from "../src/lib/discovery";
import { savedPostIds } from "../src/lib/boards";
import { useAuth } from "../src/lib/auth";
import { loadPlace, savePlace, withServices, type HomePlace } from "../src/lib/home";
import type { Post } from "../src/lib/inspiration-browse";
import { NO_FILTERS, POPULAR_SEARCHES, clearRecentSearches, fetchSuggestions, filterCount, loadRecentSearches, normalize, rememberSearch, searchBusinesses, searchLooks, searchProfessionals, searchServices, type SearchFilters, type Suggestion } from "../src/lib/search";
import { c } from "../src/theme";

const BUSINESS_SLUG: Record<string, string> = Object.fromEntries(HOME_CATEGORIES.map((x) => [x.slug, x.businessSlug]));
const KIND_ICON: Record<Suggestion["kind"], keyof typeof Ionicons.glyphMap> = { service: "cut-outline", business: "storefront-outline", professional: "person-outline", category: "grid-outline", style: "sparkles-outline" };

/** One search box. Nothing to fill in first: type, pick a suggestion or a recent search, and see real results. Filters and location stay hidden until wanted. */
export default function SearchScreen() {
  const router = useRouter(); const { session } = useAuth(); const uid = session?.user.id ?? null;
  const params = useLocalSearchParams<{ q?: string; category?: string }>();
  const [text, setText] = useState(params.q ?? ""); const [submitted, setSubmitted] = useState(params.q ? normalize(params.q) : "");
  const [filters, setFilters] = useState<SearchFilters>({ ...NO_FILTERS, category: params.category ? (BUSINESS_SLUG[params.category] ?? null) : null });
  const [showFilters, setShowFilters] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  // location is optional and only asked for on tap
  const [place, setPlace] = useState<HomePlace | null>(null); const [picking, setPicking] = useState(false);
  useEffect(() => { loadPlace().then((p) => p && setPlace((cur) => cur ?? p)); }, []);
  const pick = (p: { lat: number; lng: number; label: string }, source: "gps" | "manual") => { const hp = { ...p, source }; setPlace(hp); savePlace(hp); setPicking(false); };
  const center = place ? { lat: place.lat, lng: place.lng, label: place.label, source: place.source } : null;
  const f: SearchFilters = { ...filters, center, radiusKm: center ? 25 : null };

  // recent searches
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => { loadRecentSearches(uid).then(setRecent); }, [uid]);
  const run = useCallback((q: string) => {
    const t = normalize(q); if (t.length < 2) return;
    setText(t); setSubmitted(t); Keyboard.dismiss(); rememberSearch(uid, t).then(setRecent);
  }, [uid]);
  useEffect(() => { if (params.q) rememberSearch(uid, params.q).then(setRecent); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const clear = () => { setText(""); setSubmitted(""); input.current?.focus(); };

  // live suggestions, debounced
  const [typed, setTyped] = useState("");
  useEffect(() => { const t = setTimeout(() => setTyped(normalize(text)), 250); return () => clearTimeout(t); }, [text]);
  const editing = normalize(text) !== submitted;
  const sug = useLoad(() => (typed.length > 1 && editing ? fetchSuggestions(typed) : Promise.resolve([] as Suggestion[])), [typed, editing]);

  // saving
  const [saving, setSaving] = useState<string | null>(null); const [saved, setSaved] = useState<Set<string>>(new Set());
  const refreshSaved = useCallback(() => { if (uid) savedPostIds().then(setSaved).catch(() => {}); else setSaved(new Set()); }, [uid]);
  useEffect(() => { refreshSaved(); }, [refreshSaved]);
  const onSave = useCallback((p: Post) => { if (!uid) router.push("/login"); else setSaving(p.id); }, [uid, router]);
  const onOpen = useCallback((p: Post) => router.push({ pathname: "/inspiration/[id]", params: { id: p.id } }), [router]);

  const showing = submitted.length > 1 && !editing;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 8, gap: 6 }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close search" hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={24} color={c.ink} /></Pressable>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 24, paddingHorizontal: 14 }}>
          <Ionicons name="search" size={18} color={c.stone} />
          <TextInput ref={input} value={text} onChangeText={setText} autoFocus={!params.q} returnKeyType="search" onSubmitEditing={() => run(text)} autoCorrect={false}
            placeholder="Search services, styles or professionals..." placeholderTextColor={c.stone} accessibilityLabel="Search services, styles or professionals"
            style={{ flex: 1, minHeight: 48, paddingHorizontal: 10, color: c.ink, fontSize: 15 }} />
          {!!text && <Pressable onPress={clear} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search"><Ionicons name="close-circle" size={19} color={c.stone} /></Pressable>}
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 10, gap: 10 }}>
        <Pressable onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={place ? `Location ${place.label}. Change` : "Add a location"} style={{ flexDirection: "row", alignItems: "center", minHeight: 34 }}>
          <Ionicons name="location-outline" size={15} color={c.forest} /><Text style={{ color: c.forest, fontSize: 13, marginLeft: 4, fontWeight: "600" }}>{place ? place.label : "Add location"}</Text>
          <Text style={{ color: c.stone, fontSize: 12, marginLeft: 6 }}>{place ? "Change" : "optional"}</Text>
        </Pressable>
        {place && <Pressable onPress={() => setPlace(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove location"><Ionicons name="close" size={15} color={c.stone} /></Pressable>}
        {showing && <Pressable onPress={() => setShowFilters((v) => !v)} accessibilityRole="button" style={{ marginLeft: "auto", flexDirection: "row", alignItems: "center", minHeight: 34 }}>
          <Ionicons name="options-outline" size={16} color={c.forest} /><Text style={{ color: c.forest, fontSize: 13, marginLeft: 4, fontWeight: "600" }}>Filters{filterCount(f) ? ` (${filterCount(f)})` : ""}</Text></Pressable>}
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 48, paddingTop: 8 }}>
        {showing && showFilters && <FilterPanel f={filters} setF={setFilters} hasPlace={!!place} />}

        {!text && (
          <View style={{ paddingHorizontal: 20 }}>
            {recent.length > 0 && (<>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 14 }}>
                <Text style={label}>RECENT</Text>
                <Pressable onPress={() => { clearRecentSearches(uid); setRecent([]); }} hitSlop={10} accessibilityRole="button"><Text style={{ color: c.forest, fontSize: 13, fontWeight: "600" }}>Clear history</Text></Pressable>
              </View>
              {recent.map((r) => <Pressable key={r} onPress={() => run(r)} accessibilityRole="button" style={row}><Ionicons name="time-outline" size={18} color={c.stone} /><Text style={{ marginLeft: 12, color: c.ink, fontSize: 15 }}>{r}</Text></Pressable>)}
            </>)}
            <Text style={[label, { marginTop: 20 }]}>POPULAR</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10 }}>{POPULAR_SEARCHES.map((p) => <Chip key={p} label={p} on={false} onPress={() => run(p)} />)}</View>
            <Text style={[label, { marginTop: 14 }]}>CATEGORIES</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10 }}>{HOME_CATEGORIES.map((x) => <Chip key={x.slug} label={x.name} on={false} onPress={() => run(x.name)} />)}</View>
          </View>)}

        {!!text && editing && (
          <View style={{ paddingHorizontal: 20 }}>
            {sug.error ? <SectionError message={sug.error} onRetry={sug.reload} /> : (sug.data ?? []).map((s) => (
              <Pressable key={`${s.kind}:${s.label}`} onPress={() => run(s.query)} accessibilityRole="button" style={row}>
                <Ionicons name={KIND_ICON[s.kind]} size={18} color={c.stone} />
                <View style={{ marginLeft: 12, flex: 1 }}><Text style={{ color: c.ink, fontSize: 15 }}>{s.label}</Text>{!!s.hint && <Text style={{ color: c.stone, fontSize: 12 }}>{s.hint}</Text>}</View>
                <Text style={{ color: c.stone, fontSize: 11 }}>{s.kind}</Text>
              </Pressable>))}
            {normalize(text).length > 1 && <Pressable onPress={() => run(text)} accessibilityRole="button" style={row}><Ionicons name="search" size={18} color={c.forest} /><Text style={{ marginLeft: 12, color: c.forest, fontWeight: "600" }}>Search for “{normalize(text)}”</Text></Pressable>}
          </View>)}

        {showing && <Results q={submitted} f={f} place={place} saved={saved} onSave={onSave} onOpen={onOpen} />}
      </ScrollView>
      <LocationPicker visible={picking} onClose={() => setPicking(false)} onPick={pick} />
      <SaveSheet target={saving ? { postId: saving } : null} onClose={() => setSaving(null)} onChanged={refreshSaved} />
    </SafeAreaView>);
}
const label = { fontSize: 11, letterSpacing: 2.2, color: c.gold } as const;
const row = { flexDirection: "row", alignItems: "center", minHeight: 48, borderBottomWidth: 1, borderColor: c.line } as const;

function FilterPanel({ f, setF, hasPlace }: { f: SearchFilters; setF: (f: SearchFilters) => void; hasPlace: boolean }) {
  const cats = HOME_CATEGORIES.map((x) => ({ slug: x.businessSlug, name: x.name }));
  return (
    <View style={{ marginHorizontal: 20, marginBottom: 12, padding: 14, borderRadius: 16, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line }}>
      <Text style={label}>CATEGORY</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>{cats.map((x) => <Chip key={x.slug} label={x.name} on={f.category === x.slug} onPress={() => setF({ ...f, category: f.category === x.slug ? null : x.slug })} />)}</View>
      <Text style={[label, { marginTop: 10 }]}>PRICE</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>{(Object.keys(PRICE_BANDS) as PriceBand[]).map((k) => <Chip key={k} label={PRICE_BANDS[k].label} on={f.price === k} onPress={() => setF({ ...f, price: k })} />)}</View>
      <Text style={[label, { marginTop: 10 }]}>RATING</Text>
      <View style={{ flexDirection: "row", marginTop: 8 }}>{[0, 4, 4.5].map((r) => <Chip key={r} label={r ? `${r}+ ★` : "Any"} on={f.minRating === r} onPress={() => setF({ ...f, minRating: r })} />)}</View>
      <Text style={[label, { marginTop: 10 }]}>HAS OPENINGS</Text>
      <View style={{ flexDirection: "row", marginTop: 8 }}>{([["any", "Any time"], ["today", "Today"], ["week", "This week"]] as const).map(([k, l]) => <Chip key={k} label={l} on={f.avail === k} onPress={() => setF({ ...f, avail: k })} />)}</View>
      <Text style={{ color: c.stone, fontSize: 12, marginTop: 10, lineHeight: 17 }}>{hasPlace ? "Showing businesses within 25 km of your location." : "Add a location above to see only nearby businesses."} Choose the date and time when you book.</Text>
      <Pressable onPress={() => setF({ ...NO_FILTERS })} accessibilityRole="button" style={{ marginTop: 8 }}><Text style={{ color: c.forest, fontWeight: "600" }}>Reset filters</Text></Pressable>
    </View>);
}

function Results({ q, f, place, saved, onSave, onOpen }: { q: string; f: SearchFilters; place: HomePlace | null; saved: Set<string>; onSave: (p: Post) => void; onOpen: (p: Post) => void }) {
  const router = useRouter();
  const fk = JSON.stringify([f.category, f.price, f.minRating, f.avail, f.center?.lat, f.center?.lng]);
  const biz = useLoad(async () => withServices(await searchBusinesses(q, f)), [q, fk]);
  const svc = useLoad(() => searchServices(q), [q]);
  const pros = useLoad(() => searchProfessionals(q), [q]);
  const looks = useLoad(() => searchLooks(q, f.category), [q, f.category]);
  const [a, b] = splitColumns(looks.data ?? []);
  const busy = biz.loading || svc.loading || pros.loading || looks.loading;
  const none = !busy && !biz.data?.length && !svc.data?.length && !pros.data?.length && !looks.data?.length;
  return (
    <View style={{ paddingTop: 4 }}>
      {none && <EmptyNote title="Nothing found" body={`No published businesses, services or looks match “${q}”${filterCount(f) ? " with these filters" : ""}. Try a style, a service or another city.`} />}
      {(biz.loading || biz.error || !!biz.data?.length) && (
        <View style={{ marginBottom: 22 }}>
          <SectionTitle title="Businesses" />
          {biz.error ? <SectionError message={biz.error} onRetry={biz.reload} /> : biz.loading ? <Text style={{ color: c.stone, paddingHorizontal: 20 }}>Searching…</Text> :
            <View style={{ paddingHorizontal: 20, gap: 12 }}>{biz.data!.map((x, i) => <ProCard key={x.id} b={x} wide showDistance={!!place} seed={i} />)}</View>}
        </View>)}
      {(svc.error || !!svc.data?.length) && (
        <View style={{ marginBottom: 22 }}>
          <SectionTitle title="Services" />
          {svc.error ? <SectionError message={svc.error} onRetry={svc.reload} /> : (
            <View style={{ paddingHorizontal: 20 }}>{svc.data!.map((s) => (
              <Pressable key={s.id} onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: s.businessSlug } })} accessibilityRole="button" style={[row, { paddingVertical: 8 }]}>
                <View style={{ flex: 1 }}><Text style={{ color: c.ink, fontSize: 15 }}>{s.name}</Text><Text style={{ color: c.stone, fontSize: 12 }}>{[s.businessName, s.city, `${s.minutes} min`].filter(Boolean).join(" · ")}</Text></View>
                <Text style={{ color: c.ink }}>{formatPHP(s.priceMinor)}</Text>
              </Pressable>))}</View>)}
        </View>)}
      {(pros.error || !!pros.data?.length) && (
        <View style={{ marginBottom: 22 }}>
          <SectionTitle title="Professionals" />
          {pros.error ? <SectionError message={pros.error} onRetry={pros.reload} /> : (
            <View style={{ paddingHorizontal: 20 }}>{pros.data!.map((p) => (
              <Pressable key={p.id} onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: p.businessSlug } })} accessibilityRole="button" style={row}>
                <Ionicons name="person-outline" size={18} color={c.stone} /><View style={{ marginLeft: 12 }}><Text style={{ color: c.ink, fontSize: 15 }}>{p.name}</Text><Text style={{ color: c.stone, fontSize: 12 }}>{p.businessName}</Text></View>
              </Pressable>))}</View>)}
        </View>)}
      {(looks.loading || looks.error || !!looks.data?.length) && (
        <View>
          <SectionTitle title="Related inspiration" />
          <View style={{ paddingHorizontal: 20 }}>
            {looks.error ? <SectionError message={looks.error} onRetry={looks.reload} /> : looks.loading ? <FeedSkeleton /> : (
              <View style={{ flexDirection: "row", gap: 12 }}>{[a, b].map((col, i) => <View key={i} style={{ flex: 1 }}>{col.map((p) => <InspirationCard key={p.id} p={p} saved={saved.has(p.id)} onSave={onSave} onPress={onOpen} showCategory />)}</View>)}</View>)}
          </View>
        </View>)}
    </View>);
}
