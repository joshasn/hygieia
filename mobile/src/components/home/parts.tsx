import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { memo, useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CATEGORIES } from "../../config/site";
import { formatPHP } from "../../config/locale";
import { HOME_CATEGORIES, type HomeCategory } from "../../config/home";
import { fetchCategoryCover, type Pro } from "../../lib/home";
import { PH_AREAS, distanceLabel, getCurrentPosition, searchPlace, type Place } from "../../lib/location";
import { c, serif } from "../../theme";
import { Photo } from "../ui";

/** Loads something once (and again on `reload`), keeping the error so every section can show its own retry. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>(); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true; setLoading(true); setError(null);
    fn().then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e?.message ?? "Couldn't load."); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [...deps, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { data, loading, error, reload };
}

export function SectionTitle({ eyebrow, title, action, onAction }: { eyebrow?: string; title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingHorizontal: 20, marginBottom: 12 }}>
      <View style={{ flex: 1 }}>
        {!!eyebrow && <Text style={{ fontSize: 11, letterSpacing: 2.2, color: c.gold, marginBottom: 4 }}>{eyebrow.toUpperCase()}</Text>}
        <Text accessibilityRole="header" style={{ fontFamily: serif, fontSize: 26, color: c.ink, letterSpacing: -0.3 }}>{title}</Text>
      </View>
      {!!action && <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button"><Text style={{ color: c.forest, fontSize: 13, fontWeight: "600" }}>{action}</Text></Pressable>}
    </View>);
}

export function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={{ marginHorizontal: 20, padding: 16, borderRadius: 14, backgroundColor: c.sand, alignItems: "center" }}>
      <Text style={{ color: c.stone, textAlign: "center", lineHeight: 19 }}>Couldn&apos;t load this. Check your connection and try again.</Text>
      <Text style={{ color: c.stone, fontSize: 11, marginTop: 4 }} numberOfLines={1}>{message}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button" style={{ marginTop: 10, minHeight: 40, justifyContent: "center", paddingHorizontal: 18, borderRadius: 20, borderWidth: 1, borderColor: c.forest }}><Text style={{ color: c.forest, fontWeight: "600" }}>Try again</Text></Pressable>
    </View>);
}

export function EmptyNote({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ marginHorizontal: 20, padding: 22, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, alignItems: "center" }}>
      <Ionicons name="images-outline" size={26} color={c.gold} />
      <Text style={{ fontFamily: serif, fontSize: 18, color: c.ink, marginTop: 8, textAlign: "center" }}>{title}</Text>
      <Text style={{ color: c.stone, marginTop: 4, textAlign: "center", lineHeight: 19 }}>{body}</Text>
    </View>);
}

// ─── header ───
export function HomeHeader({ name, unread, place, onSearch, onLocation, onBell }: { name: string | null; unread: number; place: string | null; onSearch: () => void; onLocation: () => void; onBell: () => void }) {
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={{ fontFamily: serif, fontSize: 20, letterSpacing: 6, color: c.forest }}>HYGIEIA</Text>
        <Pressable onPress={onBell} accessibilityRole="button" accessibilityLabel={unread ? `Notifications, ${unread} unread` : "Notifications"} hitSlop={8}
          style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.paper, borderWidth: 1, borderColor: c.line }}>
          <Ionicons name="notifications-outline" size={21} color={c.ink} />
          {unread > 0 && <View style={{ position: "absolute", top: 8, right: 9, minWidth: 8, height: 8, borderRadius: 4, backgroundColor: c.clay }} />}
        </Pressable>
      </View>
      <Text style={{ color: c.stone, fontSize: 14, marginTop: 14 }}>{name ? `Welcome back, ${name}` : "Welcome to HYGIEIA"}</Text>
      <Text style={{ fontFamily: serif, fontSize: 34, lineHeight: 38, color: c.ink, letterSpacing: -0.6, marginTop: 2 }}>Find your next look</Text>
      <Pressable onPress={onSearch} accessibilityRole="search" accessibilityLabel="Search services, styles or professionals"
        style={{ flexDirection: "row", alignItems: "center", backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 26, paddingHorizontal: 16, minHeight: 52, marginTop: 16, shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
        <Ionicons name="search" size={19} color={c.forest} />
        <Text style={{ flex: 1, marginLeft: 10, color: c.stone, fontSize: 15 }} numberOfLines={1}>Search services, styles or professionals...</Text>
      </Pressable>
      <Pressable onPress={onLocation} accessibilityRole="button" accessibilityLabel={place ? `Location ${place}. Change` : "Add a location"} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", marginTop: 10, alignSelf: "flex-start", minHeight: 30 }}>
        <Ionicons name="location-outline" size={15} color={c.forest} />
        <Text style={{ color: c.forest, fontSize: 13, marginLeft: 4, fontWeight: "600" }}>{place ?? "Add location"}</Text>
        <Text style={{ color: c.stone, fontSize: 12, marginLeft: 6 }}>{place ? "Change" : "optional"}</Text>
      </Pressable>
    </View>);
}

// ─── category shortcuts (config-driven; add a category in config/home.ts) ───
const CategoryCard = memo(function CategoryCard({ cat, onPress }: { cat: HomeCategory; onPress: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { fetchCategoryCover(cat.slug).then(setUrl).catch(() => {}); }, [cat.slug]);
  const i = HOME_CATEGORIES.indexOf(cat);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${cat.name}. Find professionals`} style={{ width: 112 }}>
      <View style={{ borderRadius: 18, overflow: "hidden", height: 138, backgroundColor: c.sand }}>
        {url ? <Image source={{ uri: url }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Photo seed={i + 2} height={138} label="" />}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: "rgba(27,24,22,0.38)" }}>
          <Text style={{ color: "#fff", fontFamily: serif, fontSize: 17 }}>{cat.name}</Text>
        </View>
      </View>
    </Pressable>);
});
export function CategoryShortcuts({ onOpen }: { onOpen: (slug: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
      {HOME_CATEGORIES.map((cat) => <CategoryCard key={cat.slug} cat={cat} onPress={() => onOpen(cat.slug)} />)}
    </ScrollView>);
}

// ─── professionals ───
const catName = (slug: string) => CATEGORIES.find((x) => x.slug === slug)?.name ?? (slug === "tattoos" ? "Tattoos" : slug);
export const ProCard = memo(function ProCard({ b, wide, showDistance, seed = 0 }: { b: Pro; wide?: boolean; showDistance?: boolean; seed?: number }) {
  const router = useRouter();
  const img = b.coverUrl ?? b.logoUrl;
  const go = () => router.push({ pathname: "/b/[slug]", params: { slug: b.slug } });
  const dist = showDistance ? distanceLabel(b.distanceKm) : null;
  return (
    <Pressable onPress={go} accessibilityRole="button" accessibilityLabel={`${b.name}. View profile`}
      style={{ width: wide ? undefined : 232, backgroundColor: c.paper, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: c.line, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 }}>
      {img ? <Image source={{ uri: img }} style={{ width: "100%", height: wide ? 170 : 150, backgroundColor: c.sand }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Photo seed={seed} height={wide ? 170 : 150} label="" />}
      <View style={{ padding: 14 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
          <Text style={{ fontFamily: serif, fontSize: 18, color: c.ink, flex: 1, paddingRight: 8 }} numberOfLines={1}>{b.name}{b.verified ? "  ✓" : ""}</Text>
          {b.reviewCount > 0 && <Text style={{ fontSize: 13, color: c.ink }}>★ {b.rating.toFixed(1)} <Text style={{ color: c.stone }}>({b.reviewCount})</Text></Text>}
        </View>
        <Text style={{ fontSize: 13, color: c.stone, marginTop: 2 }} numberOfLines={1}>{[b.city, dist].filter(Boolean).join(" · ") || "Location not listed"}</Text>
        {b.categorySlugs.length > 0 && <Text style={{ fontSize: 12, color: c.forest, marginTop: 6 }} numberOfLines={1}>{b.categorySlugs.map(catName).join(" · ")}</Text>}
        {wide && b.services.length > 0 && <Text style={{ fontSize: 12, color: c.stone, marginTop: 4 }} numberOfLines={2}>{b.services.join(" · ")}</Text>}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
          <Text style={{ fontSize: 13, color: c.stone }}>{b.minPriceMinor > 0 ? `From ${formatPHP(b.minPriceMinor)}` : ""}</Text>
          <View style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 18, backgroundColor: c.forest }}><Text style={{ color: c.ivory, fontSize: 13, fontWeight: "600" }}>View profile</Text></View>
        </View>
      </View>
    </Pressable>);
});

export function ProRow({ pros, showDistance }: { pros: Pro[]; showDistance?: boolean }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingVertical: 4 }}>
      {pros.map((b, i) => <ProCard key={b.id} b={b} seed={i} showDistance={showDistance} />)}
    </ScrollView>);
}
export function ProSkeleton() {
  return <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 20 }}>{[0, 1].map((i) => <View key={i} style={{ width: 232, height: 270, borderRadius: 18, backgroundColor: c.sand }} />)}</View>;
}

// ─── AI Studio promo ───
export function AiStudioPromo({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Create My Look, open AI Studio" style={{ marginHorizontal: 20, padding: 24, borderRadius: 22, backgroundColor: c.forest }}>
      <Text style={{ fontSize: 11, letterSpacing: 2.4, color: c.gold }}>HYGIEIA AI STUDIO</Text>
      <Text style={{ fontFamily: serif, fontSize: 30, lineHeight: 34, color: c.ivory, marginTop: 8 }}>Imagine your next look.</Text>
      <Text style={{ color: "rgba(250,247,242,0.8)", marginTop: 8, lineHeight: 21 }}>Upload a photo, describe your idea and create your own design inspiration.</Text>
      <View style={{ alignSelf: "flex-start", marginTop: 18, minHeight: 46, justifyContent: "center", paddingHorizontal: 22, borderRadius: 23, backgroundColor: c.ivory }}>
        <Text style={{ color: c.forest, fontWeight: "700" }}>Create My Look</Text>
      </View>
    </Pressable>);
}

// ─── location picker (GPS only on tap; or choose an area / search a place) ───
export function LocationPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (p: Place, source: "gps" | "manual") => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [text, setText] = useState(""); const [hits, setHits] = useState<Place[]>([]);
  const gps = async () => {
    setBusy(true); setMsg(null); const r = await getCurrentPosition(); setBusy(false);
    if (!r.ok) { setMsg(r.reason === "denied" ? "Location is off for HYGIEIA. Choose an area below instead." : "Couldn't get your location. Choose an area below instead."); return; }
    onPick({ ...r.pos, label: "Near me" }, "gps");
  };
  const search = async () => { setHits(await searchPlace(text)); if (text.trim()) setMsg(null); };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: c.ivory, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34, maxHeight: "80%" }}>
        <Text style={{ fontFamily: serif, fontSize: 22, color: c.ink }}>Choose your location</Text>
        <Text style={{ color: c.stone, fontSize: 12, marginTop: 2, lineHeight: 17 }}>Used to show businesses near you. Your exact position is never saved; a city you choose is remembered on this phone.</Text>
        <Pressable onPress={gps} disabled={busy} accessibilityRole="button" style={{ marginTop: 14, minHeight: 48, borderRadius: 24, backgroundColor: c.forest, alignItems: "center", justifyContent: "center", opacity: busy ? 0.6 : 1 }}>
          {busy ? <ActivityIndicator color={c.ivory} /> : <Text style={{ color: c.ivory, fontWeight: "600" }}>Use my current location</Text>}
        </Pressable>
        {!!msg && <Text style={{ color: c.danger, fontSize: 12, marginTop: 8 }}>{msg}</Text>}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
          <TextInput value={text} onChangeText={setText} onSubmitEditing={search} returnKeyType="search" placeholder="Search a city or place" placeholderTextColor={c.stone}
            style={{ flex: 1, minHeight: 46, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, paddingHorizontal: 12, color: c.ink }} />
          <Pressable onPress={search} accessibilityRole="button" style={{ minHeight: 46, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: c.forest, justifyContent: "center" }}><Text style={{ color: c.forest, fontWeight: "600" }}>Search</Text></Pressable>
        </View>
        <ScrollView style={{ marginTop: 12 }} keyboardShouldPersistTaps="handled">
          {hits.map((h, i) => <Pressable key={i} onPress={() => onPick(h, "manual")} style={{ minHeight: 44, justifyContent: "center", borderBottomWidth: 1, borderColor: c.line }}><Text style={{ color: c.ink }}>{h.label}</Text></Pressable>)}
          <Text style={{ color: c.stone, fontSize: 12, marginTop: 10, marginBottom: 8 }}>Popular areas</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {PH_AREAS.map((a) => (
              <Pressable key={a.label} onPress={() => onPick(a, "manual")} accessibilityRole="button" style={{ minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginRight: 8, marginBottom: 8 }}>
                <Text style={{ color: c.ink, fontSize: 13 }}>{a.label}</Text></Pressable>))}
          </View>
        </ScrollView>
        <Pressable onPress={onClose} style={{ alignItems: "center", paddingTop: 12, minHeight: 44, justifyContent: "center" }}><Text style={{ color: c.stone }}>Cancel</Text></Pressable>
      </View>
    </Modal>);
}
