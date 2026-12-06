import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Notice } from "../src/components/ui";
import { useAuth } from "../src/lib/auth";
import { savedPostIds } from "../src/lib/boards";
import { fetchFavoriteBusinesses, fetchMyBookings } from "../src/lib/data";
import { clearRecent, loadRecent, type Recent } from "../src/lib/home";
import { MAX_COLORS, MAX_STYLES, MY_STYLE_CATEGORIES, type MyStyle, attributeFieldsFor, clearMyStyle, emptyStyle, fetchMyStyle, saveMyStyle, toggle } from "../src/lib/mystyle";
import { CATALOG, fetchPreferences } from "../src/lib/preferences";
import { listGenerations } from "../src/lib/studio";
import { SWATCHES, c, serif } from "../src/theme";

const Label = ({ children }: { children: string }) => <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginTop: 24, marginBottom: 8 }}>{children}</Text>;
function Pill({ label, on, onPress, dot }: { label: string; on: boolean; onPress: () => void; dot?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, minHeight: 40, borderRadius: 20, borderWidth: 1, borderColor: on ? c.forest : c.line, backgroundColor: on ? c.forest : c.paper, marginRight: 8, marginBottom: 8 }}>
      {!!dot && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: dot, marginRight: 7, borderWidth: 1, borderColor: c.line }} />}
      <Text style={{ color: on ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
    </Pressable>);
}
const Row = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{children}</View>;

/** What the customer has told HYGIEIA about their taste, plus read-only shortcuts to what they've already saved. Nothing here is inferred. */
export default function MyStyle() {
  const router = useRouter(); const { session, loading: authLoading } = useAuth(); const uid = session?.user.id;
  const [s, setS] = useState<MyStyle>(emptyStyle()); const [loaded, setLoaded] = useState(false); const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [extra, setExtra] = useState<{ favs: { id: string; slug: string; name: string }[]; saved: number; designs: number; past: string[] } | null>(null);

  useEffect(() => {
    loadRecent().then(setRecent);
    if (!uid) return;
    let live = true;
    fetchMyStyle().then((r) => { if (live) { if (r) setS(r); setLoaded(true); } });
    (async () => {
      const [favs, ids, gens, bookings] = await Promise.all([fetchFavoriteBusinesses(uid).catch(() => []), savedPostIds().catch(() => new Set<string>()), listGenerations(60).catch(() => []), fetchMyBookings(uid).catch(() => [])]);
      const done = bookings.filter((b) => b.status === "completed").slice(0, 8);
      const prefs = await Promise.all(done.map((b) => fetchPreferences(b.id)));
      const count = new Map<string, number>(); prefs.forEach((p) => p?.styles.forEach((x) => count.set(x, (count.get(x) ?? 0) + 1)));
      if (live) setExtra({ favs, saved: ids.size, designs: gens.filter((g) => g.status === "completed").length, past: [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k) });
    })();
    return () => { live = false; };
  }, [uid]);

  const set = (p: Partial<MyStyle>) => { setS((cur) => ({ ...cur, ...p })); setDirty(true); setMsg(null); };
  const setAttr = (cat: string, key: string, v: string | string[]) => set({ attributes: { ...s.attributes, [cat]: { ...(s.attributes[cat] ?? {}), [key]: v } } });
  const styleChoices = useMemo(() => [...new Set(s.categories.flatMap((cat) => CATALOG[cat]?.styles ?? []))], [s.categories]);

  const save = async () => { setBusy(true); const r = await saveMyStyle(s); setBusy(false); if (r.ok) { setDirty(false); setMsg({ ok: true, text: "Saved." }); } else setMsg({ ok: false, text: r.error ?? "Couldn't save. Try again." }); };
  const wipe = () => Alert.alert("Delete My Style?", "This removes your saved categories, colors, styles and details. Your boards, AI designs, favorites and bookings are not affected.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => { const r = await clearMyStyle(); if (r.ok) { setS(emptyStyle()); setDirty(false); setMsg({ ok: true, text: "My Style deleted." }); } else setMsg({ ok: false, text: r.error ?? "Couldn't delete." }); } }]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "My Style", headerBackTitle: "Back" }} />
      {authLoading || (uid && !loaded) ? <ActivityIndicator style={{ marginTop: 60 }} color={c.forest} /> : !uid ? (
        <View style={{ padding: 20 }}><Notice>Sign in to save your style. You can keep browsing HYGIEIA without an account.</Notice><Button title="Sign in" onPress={() => router.push("/login")} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
          <Text style={{ fontFamily: serif, fontSize: 30, color: c.ink }}>My Style</Text>
          <Text style={{ color: c.stone, lineHeight: 20, marginTop: 6 }}>Tell HYGIEIA what you love, and we&apos;ll show you more of it. Only what you choose here is used, and it&apos;s private to you.</Text>

          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 18, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
            <View style={{ flex: 1, paddingRight: 10 }}><Text style={{ color: c.ink, fontWeight: "600" }}>Use My Style to personalize</Text><Text style={{ color: c.stone, fontSize: 12, lineHeight: 17, marginTop: 2 }}>Order your Home, looks and matches by what you chose. Turn off to keep it saved but unused.</Text></View>
            <Switch value={s.use_for_personalization} onValueChange={(v) => set({ use_for_personalization: v })} trackColor={{ true: c.forest }} accessibilityLabel="Use My Style to personalize" />
          </View>

          <Label>SERVICES I BOOK</Label>
          <Row>{MY_STYLE_CATEGORIES.map((k) => <Pill key={k} label={CATALOG[k]?.name ?? k} on={s.categories.includes(k)} onPress={() => set({ categories: toggle(s.categories, k, 9) })} />)}</Row>

          <Label>FAVORITE COLORS</Label>
          <Row>{SWATCHES.map((w) => <Pill key={w.name} label={w.name} dot={w.hex} on={s.colors.includes(w.name)} onPress={() => set({ colors: toggle(s.colors, w.name, MAX_COLORS) })} />)}</Row>

          <Label>FAVORITE STYLES</Label>
          {styleChoices.length === 0 ? <Text style={{ color: c.stone }}>Choose a service above to see its styles.</Text> : <Row>{styleChoices.map((x) => <Pill key={x} label={x} on={s.styles.includes(x)} onPress={() => set({ styles: toggle(s.styles, x, MAX_STYLES) })} />)}</Row>}

          {s.categories.map((cat) => {
            const fields = attributeFieldsFor(cat); if (!fields.length) return null;
            return (
              <View key={cat}>
                <Label>{`${(CATALOG[cat]?.name ?? cat).toUpperCase()} DETAILS`}</Label>
                {fields.map((f) => {
                  const cur = s.attributes[cat]?.[f.key];
                  const has = (v: string) => (Array.isArray(cur) ? cur.includes(v) : cur === v);
                  return (
                    <View key={f.key} style={{ marginBottom: 6 }}>
                      <Text style={{ color: c.ink, marginBottom: 6 }}>{f.label}</Text>
                      <Row>{f.choices.map((ch) => <Pill key={ch} label={ch} on={has(ch)} onPress={() => f.multi
                        ? setAttr(cat, f.key, toggle(Array.isArray(cur) ? cur : cur ? [cur] : [], ch, 12))
                        : setAttr(cat, f.key, cur === ch ? "" : ch)} />)}</Row>
                    </View>);
                })}
              </View>);
          })}

          {!!msg && <View style={{ marginTop: 12 }}><Notice kind={msg.ok ? "info" : "error"}>{msg.text}</Notice></View>}
          <View style={{ marginTop: 16, gap: 10 }}>
            <Button title={busy ? "Saving..." : "Save My Style"} onPress={save} disabled={busy || !dirty} />
            <Button title="Delete My Style" variant="secondary" onPress={wipe} />
          </View>

          <Label>FROM YOUR ACTIVITY</Label>
          {!extra ? <ActivityIndicator color={c.forest} /> : (
            <View>
              {[
                ["Saved inspiration", `${extra.saved} saved`, () => router.push("/boards")],
                ["Saved AI designs", `${extra.designs} created`, () => router.push("/studio/gallery")],
                ["Appointment history", "Past bookings", () => router.push("/bookings")],
              ].map(([t, sub, fn]) => (
                <Pressable key={t as string} onPress={fn as () => void} accessibilityRole="button" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 52, paddingHorizontal: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, marginBottom: 8 }}>
                  <View><Text style={{ color: c.ink }}>{t as string}</Text><Text style={{ fontSize: 12, color: c.stone }}>{sub as string}</Text></View><Text style={{ color: c.stone }}>›</Text></Pressable>))}
              {extra.favs.length > 0 && <><Text style={{ color: c.stone, fontSize: 12, marginTop: 8, marginBottom: 6 }}>Favorite businesses</Text>
                <Row>{extra.favs.map((f) => <Pill key={f.id} label={f.name} on={false} onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: f.slug } })} />)}</Row></>}
              {extra.past.length > 0 && <><Text style={{ color: c.stone, fontSize: 12, marginTop: 8, marginBottom: 6 }}>Styles from your past appointments</Text>
                <Row>{extra.past.map((x) => <Text key={x} style={{ fontSize: 12, color: c.forest, backgroundColor: c.forestSoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, marginRight: 6, marginBottom: 6, overflow: "hidden" }}>{x}</Text>)}</Row></>}
            </View>)}

          {recent.length > 0 && (
            <View>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 20, marginBottom: 8 }}>
                <Text style={{ color: c.stone, fontSize: 12 }}>Recently viewed (kept on this phone)</Text>
                <Pressable onPress={() => { clearRecent(); setRecent([]); }} hitSlop={10} accessibilityRole="button"><Text style={{ color: c.clay, fontWeight: "600", fontSize: 13 }}>Clear</Text></Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {recent.map((r) => (
                  <Pressable key={r.id} onPress={() => router.push({ pathname: "/inspiration/[id]", params: { id: r.id } })} accessibilityRole="button" accessibilityLabel={r.title ?? "Recently viewed look"}>
                    <Image source={{ uri: r.image_url }} style={{ width: 78, height: 100, borderRadius: 10, backgroundColor: c.sand }} accessibilityIgnoresInvertColors />
                  </Pressable>))}
              </ScrollView>
            </View>)}
        </ScrollView>)}
    </SafeAreaView>
  );
}
