import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Notice } from "../../src/components/ui";
import { SaveSheet } from "../../src/components/SaveSheet";
import { useAuth } from "../../src/lib/auth";
import { Reference, deleteReference, listReferences, uploadReference } from "../../src/lib/boards";
import { c } from "../../src/theme";

/** Private reference photos. Only the owner can read them; they are never published, and sharing them with a business is a separate, explicit step. */
export default function References() {
  const { session } = useAuth(); const uid = session?.user.id;
  const [refs, setRefs] = useState<Reference[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null); const [saving, setSaving] = useState<string | null>(null);
  const load = useCallback(() => { listReferences().then(setRefs).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { load(); }, [load]);

  const upload = async (files: { uri: string; mimeType?: string | null }[]) => {
    if (!uid || !files.length) return; setErr(null); const errors: string[] = [];
    for (let i = 0; i < files.length; i++) { setProg({ done: i, total: files.length }); const e = await uploadReference(uid, files[i]); if (e) { errors.push(e); if (/Too many|limit/.test(e)) break; } }
    setProg(null); if (errors.length) setErr([...new Set(errors)].join(" ")); load();
  };
  const fromLibrary = async () => {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (!p.granted) { setErr("Allow photo access in Settings to choose pictures."); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 5, quality: 0.85 });
    if (!r.canceled) upload(r.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType })));
  };
  const fromCamera = async () => {
    const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) { setErr("Allow camera access in Settings to take a photo."); return; }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.85 });
    if (!r.canceled) upload(r.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType })));
  };
  const del = (r: Reference) => Alert.alert("Delete this photo?", "It is removed from HYGIEIA and from any of your boards. This can't be undone.", [
    { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { try { await deleteReference(r); load(); } catch (e: any) { setErr(e.message); } } }]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Reference photos" }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 50 }}>
        <Notice>These photos are private to you. HYGIEIA does not publish them, and a business only sees one if you choose to attach it to a booking or send it.</Notice>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
          <View style={{ flex: 1 }}><Button title="Choose photos" disabled={!!prog} onPress={fromLibrary} /></View>
          <View style={{ flex: 1 }}><Button title="Take photo" variant="secondary" disabled={!!prog} onPress={fromCamera} /></View>
        </View>
        {prog && <Text style={{ color: c.stone, marginTop: 10 }}>Uploading {prog.done + 1} of {prog.total}…</Text>}
        <Text style={{ color: c.stone, fontSize: 12, marginTop: 8 }}>JPG, PNG or WebP · up to 5 MB each · up to 30 uploads per hour.</Text>
        {err && <View style={{ marginTop: 12 }}><Notice kind="error">{err}</Notice></View>}
        {!refs && !err ? <ActivityIndicator style={{ marginTop: 30 }} /> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 18 }}>
            {(refs ?? []).map((r) => (
              <View key={r.id} style={{ width: "48%" }}>
                <View style={{ aspectRatio: 0.8, borderRadius: 14, overflow: "hidden", backgroundColor: c.sand }}>
                  {r.url && <Image source={{ uri: r.url }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />}
                  <View style={{ position: "absolute", top: 6, right: 6, gap: 6 }}>
                    <Pressable onPress={() => setSaving(r.id)} hitSlop={6} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}><Ionicons name="bookmark-outline" size={16} color={c.ink} /></Pressable>
                    <Pressable onPress={() => del(r)} hitSlop={6} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" }}><Ionicons name="trash-outline" size={16} color={c.danger} /></Pressable>
                  </View>
                </View>
              </View>))}
          </View>)}
        {refs && refs.length === 0 && !prog && <View style={{ marginTop: 20 }}><Notice>No reference photos yet.</Notice></View>}
      </ScrollView>
      <SaveSheet target={saving ? { referenceId: saving } : null} onClose={() => setSaving(null)} />
    </SafeAreaView>);
}
