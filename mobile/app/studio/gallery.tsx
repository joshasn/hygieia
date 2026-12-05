import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Pill, PrimaryButton } from "../../src/components/aistudio/parts";
import { SaveSheet } from "../../src/components/SaveSheet";
import { Generation, deleteGeneration, listGenerations, savedIds, setSaved, summarize } from "../../src/lib/studio";
import { s, serif } from "../../src/theme";

/** My Gallery: everything the customer has created (history) and the ones they saved. Real rows only. */
export default function Gallery() {
  const router = useRouter(); const { width } = useWindowDimensions();
  const [items, setItems] = useState<Generation[]>([]); const [saved, setSavedSet] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<"saved" | "all">("all"); const [loading, setLoading] = useState(true); const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Generation | null>(null); const [board, setBoard] = useState<string | null>(null);
  const load = useCallback(async () => { setErr(null); try { const [g, sv] = await Promise.all([listGenerations(100), savedIds()]); setItems(g.filter((x) => x.status === "completed")); setSavedSet(sv); } catch (e: any) { setErr(e.message); } finally { setLoading(false); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const shown = items.filter((g) => (tab === "saved" ? saved.has(g.id) : true));
  const cols = width >= 1000 ? 5 : width >= 700 ? 4 : width >= 480 ? 3 : 2, gap = 12, pad = 20, maxW = 1180;
  const cell = (Math.min(width, maxW) - pad * 2 - gap * (cols - 1)) / cols;

  const toggleSaved = async (g: Generation) => {
    const next = !saved.has(g.id); const n = new Set(saved); next ? n.add(g.id) : n.delete(g.id); setSavedSet(n);
    try { await setSaved(g.id, next, g.title); } catch (e: any) { setSavedSet(new Set(saved)); setErr(e.message); }
  };
  const del = (g: Generation) => Alert.alert("Delete this design?", "It's removed from your gallery, saved list and boards, and the image file is deleted. If you shared it with a booking, the business can no longer see it. This can't be undone.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => { try { await deleteGeneration(g.id); setSel(null); setItems((x) => x.filter((y) => y.id !== g.id)); } catch (e: any) { setErr(e.message); } } }]);
  const go = (g: Generation, extra?: Record<string, string>) => { setSel(null); router.push({ pathname: "/studio/design/[id]", params: { id: g.id, ...extra } }); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: s.cream }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "My Gallery", headerStyle: { backgroundColor: s.cream }, headerShadowVisible: false }} />
      <ScrollView contentContainerStyle={{ padding: pad, paddingBottom: 50, alignSelf: "center", width: "100%", maxWidth: maxW }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        <Text style={{ fontFamily: serif, fontSize: 30, color: s.ink }}>My Gallery</Text>
        <Text style={{ color: s.muted, marginTop: 4 }}>Your AI designs, private to you.</Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}><Pill label={`All (${items.length})`} on={tab === "all"} onPress={() => setTab("all")} /><Pill label={`Saved (${items.filter((g) => saved.has(g.id)).length})`} on={tab === "saved"} onPress={() => setTab("saved")} /></View>
        {!!err && <Text accessibilityRole="alert" style={{ color: s.roseDeep, marginTop: 12 }}>{err}</Text>}
        {loading ? <ActivityIndicator style={{ marginTop: 40 }} color={s.rose} /> : shown.length === 0 ? (
          <View style={{ alignItems: "center", marginTop: 48, paddingHorizontal: 20 }}>
            <Ionicons name="images-outline" size={34} color={s.rose} />
            <Text style={{ fontFamily: serif, fontSize: 20, color: s.ink, marginTop: 10 }}>{tab === "saved" ? "Nothing saved yet" : "No designs yet"}</Text>
            <Text style={{ color: s.muted, textAlign: "center", marginTop: 4 }}>{tab === "saved" ? "Tap Save on a design you love and it will be kept here." : "Create your first look in AI Studio and it will appear here."}</Text>
            <PrimaryButton title="Create a look" icon="sparkles" onPress={() => router.replace("/studio")} style={{ marginTop: 18, paddingHorizontal: 28 }} />
          </View>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap, marginTop: 18 }}>
            {shown.map((g) => (
              <Pressable key={g.id} onPress={() => setSel(g)} accessibilityRole="button" accessibilityLabel={`Open ${g.title ?? "design"}`} style={{ width: cell }}>
                <View style={{ width: cell, height: cell * 1.25, borderRadius: 18, overflow: "hidden", backgroundColor: s.blush }}>
                  {!!g.url && <Image source={{ uri: g.url }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />}
                  {saved.has(g.id) && <View style={{ position: "absolute", top: 8, right: 8, backgroundColor: "rgba(255,255,255,0.9)", borderRadius: 999, padding: 5 }}><Ionicons name="heart" size={14} color={s.rose} /></View>}
                </View>
                <Text numberOfLines={1} style={{ fontSize: 13, color: s.ink, marginTop: 6 }}>{g.title ?? "Design"}</Text>
                <Text numberOfLines={1} style={{ fontSize: 11, color: s.muted }}>{new Date(g.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}{g.generation_type === "refine" ? " · refined" : ""}</Text>
              </Pressable>))}
          </View>)}
      </ScrollView>

      <Modal visible={!!sel} transparent animationType="slide" onRequestClose={() => setSel(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(42,31,34,0.4)" }} onPress={() => setSel(null)} accessibilityLabel="Close" />
        {sel && (
          <View style={{ backgroundColor: s.cream, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, paddingBottom: 32, maxHeight: "88%", alignSelf: "center", width: "100%", maxWidth: 560 }}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: 14 }}>
                {!!sel.url && <Image source={{ uri: sel.url }} style={{ width: 120, height: 150, borderRadius: 16, backgroundColor: s.blush }} accessibilityLabel={`AI-generated design: ${sel.title ?? ""}`} />}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: serif, fontSize: 22, color: s.ink }}>{sel.title ?? "Design"}</Text>
                  <Text style={{ color: s.muted, fontSize: 12, marginTop: 4 }}>{summarize(sel.preferences)}</Text>
                  <Text style={{ color: s.muted, fontSize: 11, marginTop: 6 }}>{new Date(sel.created_at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })} · AI-generated</Text>
                </View>
              </View>
              <View style={{ marginTop: 16 }}>
                <Row icon="expand-outline" label="Open and refine" onPress={() => go(sel)} />
                <Row icon={saved.has(sel.id) ? "heart-dislike-outline" : "heart-outline"} label={saved.has(sel.id) ? "Remove from saved" : "Save"} onPress={() => toggleSaved(sel)} />
                <Row icon="albums-outline" label="Add to a board" onPress={() => { const id = sel.id; setSel(null); setTimeout(() => setBoard(id), 250); }} />
                <Row icon="paper-plane-outline" label="Share with a business" onPress={() => go(sel, { share: "1" })} />
                <Row icon="trash-outline" label="Delete design" danger onPress={() => del(sel)} />
              </View>
            </ScrollView>
          </View>)}
      </Modal>
      <SaveSheet target={board ? { generationId: board } : null} onClose={() => setBoard(null)} />
    </SafeAreaView>);
}
function Row({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderTopWidth: 1, borderTopColor: s.line }}>
      <Ionicons name={icon} size={20} color={danger ? "#a23b2c" : s.roseDeep} /><Text style={{ color: danger ? "#a23b2c" : s.ink, fontSize: 15 }}>{label}</Text>
    </Pressable>);
}
