import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Notice } from "../../src/components/ui";
import { BoardSummary, createBoard, listBoards } from "../../src/lib/boards";
import { c, serif } from "../../src/theme";

export default function Boards() {
  const router = useRouter();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(null); listBoards().then(setBoards).catch((e) => setErr(e.message)); }, []);
  useFocusEffect(load);
  const create = async () => {
    if (!name.trim() || busy) return; setBusy(true); setErr(null);
    try { const id = await createBoard(name); setName(""); router.push({ pathname: "/boards/[id]", params: { id } }); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "My boards" }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput value={name} onChangeText={setName} placeholder="New board (e.g. My wedding nails)" placeholderTextColor={c.stone} maxLength={80} onSubmitEditing={create}
            style={{ flex: 1, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, color: c.ink }} />
          <Pressable onPress={create} disabled={!name.trim() || busy} style={{ backgroundColor: c.ink, borderRadius: 12, paddingHorizontal: 18, justifyContent: "center", opacity: !name.trim() || busy ? 0.4 : 1 }}>
            <Text style={{ color: c.ivory, fontWeight: "600" }}>Create</Text></Pressable>
        </View>
        <Pressable onPress={() => router.push("/boards/references")} style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line }}>
          <Ionicons name="camera-outline" size={22} color={c.ink} />
          <View style={{ flex: 1 }}><Text style={{ color: c.ink, fontWeight: "600" }}>My reference photos</Text><Text style={{ color: c.stone, fontSize: 12 }}>Private. Upload pictures of looks you want.</Text></View>
          <Ionicons name="chevron-forward" size={18} color={c.stone} />
        </Pressable>
        {err && <View style={{ marginTop: 14 }}><Notice kind="error">{err}</Notice></View>}
        {!boards && !err ? <ActivityIndicator style={{ marginTop: 40 }} /> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 18 }}>
            {(boards ?? []).map((b) => (
              <Pressable key={b.id} onPress={() => router.push({ pathname: "/boards/[id]", params: { id: b.id } })} style={{ width: "47.5%" }}>
                <View style={{ aspectRatio: 1, borderRadius: 16, overflow: "hidden", backgroundColor: c.sand, flexDirection: "row", flexWrap: "wrap" }}>
                  {b.covers.length === 0 ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Ionicons name="images-outline" size={28} color={c.stone} /></View>
                    : b.covers.slice(0, b.covers.length >= 4 ? 4 : 1).map((u, i, a) => <Image key={i} source={{ uri: u }} style={{ width: a.length === 1 ? "100%" : "50%", height: a.length === 1 ? "100%" : "50%" }} />)}
                </View>
                <Text style={{ fontFamily: serif, fontSize: 16, color: c.ink, marginTop: 6 }} numberOfLines={1}>{b.title}</Text>
                <Text style={{ fontSize: 12, color: c.stone }}>{b.count} {b.count === 1 ? "item" : "items"} · {b.visibility === "link" ? "Shared by link" : "Private"}</Text>
              </Pressable>))}
          </View>)}
        {boards && boards.length === 0 && <View style={{ marginTop: 24 }}><Notice>No boards yet. Save a design from Inspiration, or create a board above.</Notice><Button title="Browse inspiration" variant="secondary" onPress={() => router.back()} /></View>}
      </ScrollView>
    </SafeAreaView>);
}
