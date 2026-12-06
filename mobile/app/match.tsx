import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MatchCard } from "../src/components/MatchCard";
import { Button, Notice } from "../src/components/ui";
import { businessCategoryFor } from "../src/config/home";
import { loadPlace } from "../src/lib/home";
import { fetchPost } from "../src/lib/inspiration-browse";
import { Match, matchProfessionals, termsFromPreferences } from "../src/lib/matching";
import { fetchMyStyle, styleTerms } from "../src/lib/mystyle";
import { useAuth } from "../src/lib/auth";
import { getGeneration } from "../src/lib/studio";
import { c, serif } from "../src/theme";

const PAGE = 8;
type Look = { image: string | null; title: string; category: string | null; terms: string[]; post?: string; generation?: string; ai: boolean };

/**
 * "Find a professional for this look". The look is a published post or one of the customer's own AI Studio designs.
 * Results come from match_professionals: real published portfolios, real services and prices, no promise that anyone can recreate a design.
 */
export default function MatchScreen() {
  const { post, generation, category, terms } = useLocalSearchParams<{ post?: string; generation?: string; category?: string; terms?: string }>();
  const router = useRouter(); const { session } = useAuth(); const uid = session?.user.id;
  const [look, setLook] = useState<Look | null>(null); const [items, setItems] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true); const [more, setMore] = useState(false); const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);

  const run = useCallback(async (l: Look, offset: number, n: typeof near) => {
    try {
      const rows = await matchProfessionals({ post: l.post, category: l.post ? undefined : l.category ?? undefined, terms: l.terms, near: n, limit: PAGE, offset });
      setItems((prev) => (offset === 0 ? rows : [...prev, ...rows])); setDone(rows.length < PAGE); setErr(null);
    } catch (e) { setErr((e as Error).message || "Couldn't load professionals."); }
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      setLoading(true);
      const place = await loadPlace(); const n = place ? { lat: place.lat, lng: place.lng } : null; if (live) setNear(n);
      let l: Look | null = null;
      try {
        if (post) { const p = await fetchPost(post); if (p) l = { image: p.image_url, title: p.title ?? p.style_name ?? "This look", category: p.category_slug, terms: p.tags, post: p.id, ai: false }; }
        else if (generation) { const g = await getGeneration(generation); if (g) l = { image: g.url ?? null, title: g.title ?? "Your design", category: g.category, terms: termsFromPreferences(g.preferences), generation: g.id, ai: true }; }
        else if (category) l = { image: null, title: "", category, terms: terms ? terms.split(",") : [], ai: false };
      } catch { /* shown as not available below */ }
      // Signed-in customers who allow it: their My Style words also count towards matching portfolios.
      if (l && uid) { const my = await fetchMyStyle().catch(() => null); l = { ...l, terms: [...new Set([...l.terms, ...styleTerms(my, 4)])] }; }
      if (!live) return;
      setLook(l);
      if (l) await run(l, 0, n);
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [post, generation, category, terms, run, uid]);

  const showMore = async () => { if (!look || more) return; setMore(true); await run(look, items.length, near); setMore(false); };
  const cat = businessCategoryFor(look?.category);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Find a professional", headerBackTitle: "Back" }} />
      {loading ? <ActivityIndicator style={{ marginTop: 60 }} color={c.forest} /> : !look ? (
        <View style={{ padding: 20 }}><Notice>This look isn&apos;t available any more.</Notice><Button title="Go back" variant="secondary" onPress={() => router.back()} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            {look.image && <Image source={{ uri: look.image }} style={{ width: 76, height: 96, borderRadius: 12, backgroundColor: c.sand }} accessibilityIgnoresInvertColors />}
            <View style={{ flex: 1 }}>
              {look.ai && <Text style={{ fontSize: 10, letterSpacing: 1.6, color: c.gold }}>AI-GENERATED INSPIRATION</Text>}
              <Text style={{ fontFamily: serif, fontSize: 24, color: c.ink }} numberOfLines={2}>{look.title || "Professionals for this category"}</Text>
              {!!cat && <Text style={{ color: c.stone, marginTop: 2, textTransform: "capitalize" }}>{cat}</Text>}
            </View>
          </View>
          <Text style={{ color: c.stone, fontSize: 12, lineHeight: 17, marginTop: 14, marginBottom: 16 }}>
            Matched on category, style, published portfolio and the services each business actually offers. {look.ai ? "Your design is a concept, not a professional's work. " : ""}A more complex design may need a professional assessment, and no business can promise an exact result.
          </Text>
          {err && items.length === 0 ? <View><Notice kind="error">{err}</Notice><Button title="Try again" variant="secondary" onPress={() => { setLoading(true); run(look, 0, near).finally(() => setLoading(false)); }} /></View>
          : items.length === 0 ? (
            <View>
              <Notice>{cat ? `No published ${cat} professionals with matching services are taking bookings yet.` : "We can't match this kind of look to a service category yet."}</Notice>
              <Button title="Browse all professionals" variant="secondary" onPress={() => router.push({ pathname: "/discover", params: cat ? { category: cat } : {} })} />
            </View>
          ) : <>
            {items.map((m, i) => <MatchCard key={m.business_id} m={m} post={look.post} generation={look.generation} seed={i} />)}
            {!done && <Pressable onPress={showMore} accessibilityRole="button" style={{ minHeight: 46, alignItems: "center", justifyContent: "center" }}>{more ? <ActivityIndicator color={c.forest} /> : <Text style={{ color: c.forest, fontWeight: "600" }}>Show more</Text>}</Pressable>}
            {!!err && <Text style={{ color: c.danger, textAlign: "center", marginTop: 8 }}>{err}</Text>}
          </>}
        </ScrollView>)}
    </SafeAreaView>
  );
}
