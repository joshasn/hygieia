import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { addTo, boardsContaining, createBoard, listBoards, removeFrom, type BoardSummary } from "../lib/boards";
import { c, serif } from "../theme";

/** Bottom sheet: choose which of the customer's boards a post (or private reference) is saved to. */
export function SaveSheet({ target, onClose, onChanged }: { target: { postId?: string; referenceId?: string; generationId?: string } | null; onClose: () => void; onChanged?: () => void }) {
  const [boards, setBoards] = useState<BoardSummary[]>([]); const [inB, setInB] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true); const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(""); const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!target) return; setLoading(true); setErr(null);
    try { const [b, s] = await Promise.all([listBoards(), boardsContaining(target)]); setBoards(b); setInB(s); } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, [target]);
  useEffect(() => { if (target) { setName(""); load(); } }, [target, load]);

  const toggle = async (b: BoardSummary) => {
    if (!target || busy) return; setBusy(true); setErr(null);
    try { if (inB.has(b.id)) await removeFrom(b.id, target); else await addTo(b.id, target); await load(); onChanged?.(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const create = async () => {
    if (!target || !name.trim() || busy) return; setBusy(true); setErr(null);
    try { const id = await createBoard(name); await addTo(id, target); setName(""); await load(); onChanged?.(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} onPress={onClose} />
      <View style={{ backgroundColor: c.ivory, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34, maxHeight: "75%" }}>
        <Text style={{ fontFamily: serif, fontSize: 22, color: c.ink }}>Save to a board</Text>
        <Text style={{ color: c.stone, fontSize: 12, marginTop: 2 }}>Boards are private unless you share one.</Text>
        {err && <Text style={{ color: c.danger, marginTop: 8 }}>{err}</Text>}
        {loading ? <ActivityIndicator style={{ marginVertical: 24 }} /> : (
          <ScrollView style={{ marginTop: 10 }}>
            {boards.map((b) => (
              <Pressable key={b.id} onPress={() => toggle(b)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
                <Text style={{ flex: 1, color: c.ink, fontSize: 16 }}>{b.title}  <Text style={{ color: c.stone, fontSize: 12 }}>{b.count}</Text></Text>
                <Ionicons name={inB.has(b.id) ? "checkmark-circle" : "ellipse-outline"} size={24} color={inB.has(b.id) ? c.sage : c.stone} />
              </Pressable>))}
            {boards.length === 0 && <Text style={{ color: c.stone, marginVertical: 12 }}>No boards yet. Create your first one below.</Text>}
          </ScrollView>)}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
          <TextInput value={name} onChangeText={setName} placeholder="New board name" placeholderTextColor={c.stone} maxLength={80} onSubmitEditing={create}
            style={{ flex: 1, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: c.ink }} />
          <Pressable onPress={create} disabled={!name.trim() || busy} style={{ backgroundColor: c.ink, borderRadius: 12, paddingHorizontal: 16, justifyContent: "center", opacity: !name.trim() || busy ? 0.4 : 1 }}>
            <Text style={{ color: c.ivory, fontWeight: "600" }}>Create</Text></Pressable>
        </View>
        <Pressable onPress={onClose} style={{ alignItems: "center", paddingTop: 16 }}><Text style={{ color: c.stone }}>Done</Text></Pressable>
      </View>
    </Modal>);
}
