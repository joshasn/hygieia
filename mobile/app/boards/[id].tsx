import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, Share, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Notice } from "../../src/components/ui";
import { Board, BoardItem, deleteBoard, getItems, removeItem, reorder, setVisibility, updateBoard } from "../../src/lib/boards";
import { supabase } from "../../src/lib/supabase";
import { c, serif } from "../../src/theme";

const SITE = (process.env.EXPO_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
const imgOf = (i: BoardItem) => i.signed_url ?? i.image_url;

export default function BoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(); const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null); const [items, setItems] = useState<BoardItem[]>([]);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(false); const [title, setTitle] = useState(""); const [desc, setDesc] = useState("");
  const [sel, setSel] = useState<BoardItem | null>(null); const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const b = await supabase.from("inspiration_boards").select("*").eq("id", id).maybeSingle();
      if (b.error) throw new Error(b.error.message); if (!b.data) { setBoard(null); return; }
      setBoard(b.data as Board); setTitle(b.data.title); setDesc(b.data.description ?? ""); setItems(await getItems(id));
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); await load(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };

  const move = (it: BoardItem, d: -1 | 1) => {
    const ids = items.map((x) => x.item_id), i = ids.indexOf(it.item_id), j = i + d; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; setSel(null); run(() => reorder(id, ids));
  };
  const share = async () => {
    if (!board) return;
    if (board.visibility === "private") {
      Alert.alert("Share this board?", "Anyone with the link can see the designs you saved from businesses. Your AI-generated designs and private reference photos are never included. You can make it private again at any time.", [
        { text: "Cancel", style: "cancel" },
        { text: "Create link", onPress: () => run(async () => { const t = await setVisibility(board.id, "link"); await Share.share({ message: `${board.title} on HYGIEIA: ${SITE}/board/${t}` }); }) },
      ]);
    } else await Share.share({ message: `${board.title} on HYGIEIA: ${SITE}/board/${board.share_token}` });
  };
  const del = () => Alert.alert("Delete this board?", "The board and its saved items are removed. Designs and your uploaded photos are not deleted.", [
    { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { try { await deleteBoard(id); router.back(); } catch (e: any) { setErr(e.message); } } }]);

  if (loading) return <ActivityIndicator style={{ marginTop: 60 }} />;
  if (!board) return <View style={{ padding: 20 }}><Notice>This board doesn't exist.</Notice></View>;
  const cover = board.cover_item_id;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: board.title }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
        {edit ? (
          <View style={{ gap: 8 }}>
            <TextInput value={title} onChangeText={setTitle} maxLength={80} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, padding: 12, color: c.ink, fontFamily: serif, fontSize: 18 }} />
            <TextInput value={desc} onChangeText={setDesc} maxLength={500} multiline placeholder="Description (optional)" placeholderTextColor={c.stone} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, padding: 12, color: c.ink, minHeight: 70 }} />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}><Button title="Save" disabled={busy || !title.trim()} onPress={() => run(async () => { await updateBoard(id, { title: title.trim(), description: desc.trim() || null }); setEdit(false); })} /></View>
              <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={() => { setEdit(false); setTitle(board.title); setDesc(board.description ?? ""); }} /></View>
            </View>
          </View>
        ) : (
          <View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontFamily: serif, fontSize: 28, color: c.ink, flex: 1 }}>{board.title}</Text>
              {!board.is_default && <Pressable onPress={() => setEdit(true)} hitSlop={8}><Ionicons name="create-outline" size={22} color={c.ink} /></Pressable>}
            </View>
            {!!board.description && <Text style={{ color: c.stone, marginTop: 6, lineHeight: 20 }}>{board.description}</Text>}
            <Text style={{ color: c.stone, fontSize: 12, marginTop: 6 }}>{items.length} {items.length === 1 ? "item" : "items"} · {board.visibility === "link" ? "Shared by link" : "Private"}</Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
              <View style={{ flex: 1 }}><Button title={board.visibility === "link" ? "Share link" : "Share…"} variant="secondary" onPress={share} /></View>
              {board.visibility === "link" && <View style={{ flex: 1 }}><Button title="Make private" variant="secondary" disabled={busy} onPress={() => run(() => setVisibility(board.id, "private"))} /></View>}
            </View>
          </View>)}
        {err && <View style={{ marginTop: 12 }}><Notice kind="error">{err}</Notice></View>}

        {items.length === 0 ? <View style={{ marginTop: 24 }}><Notice>Nothing here yet. Save designs from Inspiration, or add your own reference photos.</Notice></View> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 18 }}>
            {items.map((it) => (
              <Pressable key={it.item_id} onPress={() => setSel(it)} style={{ width: "48%" }}>
                <View style={{ aspectRatio: 0.8, borderRadius: 14, overflow: "hidden", backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}>
                  {it.available && imgOf(it) ? <Image source={{ uri: imgOf(it)! }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                    : <View style={{ padding: 10 }}><Ionicons name="eye-off-outline" size={22} color={c.stone} /><Text style={{ color: c.stone, fontSize: 12, marginTop: 4 }}>No longer available</Text></View>}
                  {cover === it.item_id && <View style={{ position: "absolute", top: 6, left: 6, backgroundColor: c.ink, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: c.ivory, fontSize: 10 }}>COVER</Text></View>}
                  {it.generation_id && <View style={{ position: "absolute", bottom: 6, left: 6, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ fontSize: 10, color: c.clay }}>AI-generated</Text></View>}
                  {it.reference_id && <View style={{ position: "absolute", bottom: 6, left: 6, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ fontSize: 10, color: c.ink }}>My reference</Text></View>}
                </View>
                <Text style={{ fontSize: 12, color: c.ink, marginTop: 4 }} numberOfLines={1}>{it.generation_id ? it.generation_title ?? "AI-generated design" : it.reference_id ? it.reference_title ?? "Reference photo" : it.title ?? ""}</Text>
                {!!it.business_name && <Text style={{ fontSize: 11, color: c.stone }} numberOfLines={1}>{it.business_name}</Text>}
              </Pressable>))}
          </View>)}
        {!board.is_default && <Pressable onPress={del} style={{ alignItems: "center", marginTop: 30 }}><Text style={{ color: c.danger }}>Delete board</Text></Pressable>}
      </ScrollView>

      <Modal visible={!!sel} transparent animationType="fade" onRequestClose={() => setSel(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" }} onPress={() => setSel(null)}>
          <View style={{ backgroundColor: c.ivory, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34 }}>
            {sel?.generation_id && sel.available && <Row icon="sparkles-outline" label="Open AI design" onPress={() => { const g = sel.generation_id!; setSel(null); router.push({ pathname: "/studio/design/[id]", params: { id: g } }); }} />}
            {sel?.post_id && sel.available && <Row icon="open-outline" label="Open design" onPress={() => { const p = sel.post_id!; setSel(null); router.push({ pathname: "/inspiration/[id]", params: { id: p } }); }} />}
            {sel?.available && (sel.post_id || sel.generation_id) && <Row icon="search-outline" label="Find a professional for this look" onPress={() => { const it = sel!; setSel(null); router.push({ pathname: "/match", params: it.post_id ? { post: it.post_id } : { generation: it.generation_id! } }); }} />}
            {sel?.available && <Row icon="image-outline" label="Use as board cover" onPress={() => { const i = sel!.item_id; setSel(null); run(() => updateBoard(id, { cover_item_id: i })); }} />}
            <Row icon="arrow-back-outline" label="Move earlier" onPress={() => move(sel!, -1)} />
            <Row icon="arrow-forward-outline" label="Move later" onPress={() => move(sel!, 1)} />
            <Row icon="trash-outline" label="Remove from board" danger onPress={() => { const i = sel!.item_id; setSel(null); run(() => removeItem(i)); }} />
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>);
}
function Row({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return <Pressable onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.line }}>
    <Ionicons name={icon} size={20} color={danger ? c.danger : c.ink} /><Text style={{ color: danger ? c.danger : c.ink, fontSize: 16 }}>{label}</Text></Pressable>;
}
