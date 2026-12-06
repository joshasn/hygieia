import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SaveSheet } from "../../../src/components/SaveSheet";
import { AiBadge, Chip, ChipRow, Field, Heading } from "../../../src/components/studio";
import { Button, Notice } from "../../../src/components/ui";
import { useAuth } from "../../../src/lib/auth";
import { Booking, fetchMyBookings } from "../../../src/lib/data";
import { Generation, REFINE_IDEAS, StudioApiError, deleteGeneration, generate, getGeneration, newKey, savedIds, sessionVersions, setSaved, shareWithBooking, summarize } from "../../../src/lib/studio";
import { c, serif } from "../../../src/theme";

export default function DesignScreen() {
  const { id, share: shareParam } = useLocalSearchParams<{ id: string; share?: string }>(); const router = useRouter(); const { session } = useAuth();
  const { width } = useWindowDimensions();
  const [g, setG] = useState<Generation | null>(null); const [versions, setVersions] = useState<Generation[]>([]); const [saved, setSavedState] = useState(false);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [instr, setInstr] = useState(""); const [board, setBoard] = useState(false); const [shareOpen, setShareOpen] = useState(false); const [bookings, setBookings] = useState<Booking[] | null>(null);
  const abort = useRef<AbortController | null>(null); const keyRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const x = await getGeneration(id); setG(x);
      if (x) { const [v, s] = await Promise.all([sessionVersions(x.session_id), savedIds()]); setVersions(v); setSavedState(s.has(x.id)); }
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (shareParam === "1" && g?.url) openShare(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareParam, g?.id]);

  const run = async (input: Parameters<typeof generate>[0]) => {
    setErr(null); setBusy(true);
    try {
      const ctl = new AbortController(); abort.current = ctl; keyRef.current = keyRef.current ?? newKey();
      const r = await generate({ ...input, key: keyRef.current }, ctl.signal); keyRef.current = null; setInstr("");
      router.replace({ pathname: "/studio/design/[id]", params: { id: r.generationId } });
    } catch (e: any) {
      if (!(e instanceof StudioApiError) || !["network", "in_progress", "cancelled"].includes(e.code)) keyRef.current = null;
      setErr(e instanceof StudioApiError && e.code === "cancelled" ? "Cancelled. If the design had already finished you'll find it in your history." : e.message);
    } finally { setBusy(false); abort.current = null; }
  };
  const refine = (text: string) => { if (g && text.trim()) run({ type: "refine", parentId: g.id, instruction: text.trim(), preferences: g.preferences, referenceId: null }); };
  const regenerate = () => {
    if (!g) return;
    if (g.generation_type === "refine" && g.parent_generation_id) run({ type: "refine", parentId: g.parent_generation_id, instruction: g.input_description ?? "", preferences: g.preferences });
    else run({ type: "create", description: g.input_description ?? "", preferences: g.preferences, referenceId: g.reference_id, sessionId: g.session_id });
  };
  const toggleSaved = async () => { if (!g) return; const next = !saved; setSavedState(next); try { await setSaved(g.id, next, g.title); } catch (e: any) { setSavedState(!next); setErr(e.message); } };
  const del = () => Alert.alert("Delete this design?", "It's removed from your history, saved list and boards, and the image file is deleted. If you shared it with a booking, the business can no longer see it. This can't be undone.", [
    { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { try { await deleteGeneration(id); router.replace("/studio/gallery"); } catch (e: any) { setErr(e.message); } } }]);
  const openShare = async () => {
    setShareOpen(true); if (bookings || !session) return;
    try { const all = await fetchMyBookings(session.user.id); setBookings(all.filter((b) => ["confirmed", "pending_payment"].includes(b.status) && new Date(b.starts_at) > new Date())); } catch (e: any) { setErr(e.message); setBookings([]); }
  };
  const share = (b: Booking) => Alert.alert(`Share with ${b.business?.name ?? "this business"}?`, "Their team will see this image and its title on this booking. It stays labelled as an AI-generated concept. You can remove it from the booking at any time.", [
    { text: "Cancel", style: "cancel" },
    { text: "Share", onPress: async () => { try { await shareWithBooking(b.id, id); setShareOpen(false); Alert.alert("Shared", `${b.business?.name ?? "The business"} can now see this design on your booking.`); } catch (e: any) { setErr(e.message); } } }]);

  if (loading) return <ActivityIndicator style={{ marginTop: 60 }} />;
  if (!g) return <View style={{ padding: 20 }}><Notice>{err ?? "This design doesn't exist or isn't yours."}</Notice></View>;
  const ok = g.status === "completed" && !!g.url, size = Math.min(width - 40, 520);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: g.title ?? "Design" }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        {ok ? (
          <View>
            <Image source={{ uri: g.url! }} style={{ width: size, height: size, borderRadius: 20, backgroundColor: c.sand, alignSelf: "center" }} resizeMode="cover" accessibilityLabel={`AI-generated design: ${g.title ?? ""}`} />
            <View style={{ position: "absolute", top: 12, left: Math.max((width - 40 - size) / 2, 0) + 12 }}><AiBadge light /></View>
          </View>
        ) : g.status === "failed" ? (
          <Notice kind="error">{g.error_message ?? "This design couldn't be created."} No part of your allowance was used.</Notice>
        ) : <Notice>This design is still being created or its image isn't available.</Notice>}

        <Text style={{ fontFamily: serif, fontSize: 28, color: c.ink, marginTop: 18 }}>{g.title ?? "Nail design"}</Text>
        <Text style={{ color: c.stone, marginTop: 4 }}>{g.generation_type === "refine" ? `Refined: “${g.input_description}”` : summarize(g.preferences) || "Nail design"}</Text>
        {g.generation_type === "create" && !!g.input_description && <Text style={{ color: c.stone, marginTop: 6, lineHeight: 20 }}>“{g.input_description}”</Text>}
        <Text style={{ color: c.stone, fontSize: 12, marginTop: 6 }}>Created {new Date(g.created_at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}</Text>
        {err && <Notice kind="error">{err}</Notice>}

        {ok && <View style={{ marginTop: 16 }}><Button title="Find a professional for this look" onPress={() => router.push({ pathname: "/match", params: { generation: g.id } })} /></View>}
        {ok && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
            <Chip label={saved ? "Saved ♥" : "Save"} on={saved} onPress={toggleSaved} />
            <Chip label="Add to board" onPress={() => setBoard(true)} />
            <Chip label="Share with a business" onPress={openShare} />
            <Chip label="Regenerate" onPress={regenerate} />
          </View>)}

        {ok && (
          <Field label="Refine this design" hint="We'll change this design, not start a new one. Each refinement uses one of your monthly designs.">
            <TextInput value={instr} onChangeText={setInstr} editable={!busy} maxLength={300} placeholder="e.g. make it shorter and more natural" placeholderTextColor={c.stone} accessibilityLabel="Refinement instruction"
              style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 12, padding: 12, color: c.ink, fontSize: 15 }} />
            <View style={{ marginTop: 10 }}><ChipRow>{REFINE_IDEAS.map((x) => <Chip key={x} label={x} onPress={() => !busy && refine(x)} />)}</ChipRow></View>
            <View style={{ marginTop: 12 }}><Button title="Refine" disabled={busy || instr.trim().length < 3} onPress={() => refine(instr)} /></View>
          </Field>)}
        {g.status === "failed" && <View style={{ marginTop: 16 }}><Button title="Try again" disabled={busy} onPress={regenerate} /></View>}
        {busy && (
          <View style={{ alignItems: "center", marginTop: 18 }}>
            <ActivityIndicator size="large" color={c.ink} /><Text style={{ marginTop: 10, color: c.ink }}>Creating your design…</Text>
            <Pressable onPress={() => abort.current?.abort()} style={{ marginTop: 12 }}><Text style={{ textDecorationLine: "underline", color: c.ink }}>Cancel</Text></Pressable>
          </View>)}

        {versions.length > 1 && (
          <View style={{ marginTop: 28 }}>
            <Heading size={20}>Versions</Heading>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, marginTop: 10 }}>
              {versions.map((v, i) => (
                <Pressable key={v.id} onPress={() => v.id !== id && router.replace({ pathname: "/studio/design/[id]", params: { id: v.id } })} style={{ width: 90 }}>
                  {v.url ? <Image source={{ uri: v.url }} style={{ width: 90, height: 110, borderRadius: 12, backgroundColor: c.sand, borderWidth: v.id === id ? 2 : 0, borderColor: c.ink }} />
                    : <View style={{ width: 90, height: 110, borderRadius: 12, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Ionicons name="alert-circle-outline" size={20} color={c.stone} /></View>}
                  <Text style={{ fontSize: 11, color: c.stone, marginTop: 3 }}>{i === 0 ? "Original" : v.generation_type === "refine" ? "Refined" : "Version"} {i + 1}</Text>
                </Pressable>))}
            </ScrollView>
          </View>)}

        <Notice>AI-generated concept. It isn't work completed by any business, and a professional may not be able to reproduce it exactly.</Notice>
        <Pressable onPress={del} style={{ alignItems: "center", marginTop: 14 }}><Text style={{ color: c.danger }}>Delete this design</Text></Pressable>
      </ScrollView>

      <SaveSheet target={board ? { generationId: id } : null} onClose={() => setBoard(false)} />
      <Modal visible={shareOpen} transparent animationType="slide" onRequestClose={() => setShareOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} onPress={() => setShareOpen(false)} />
        <View style={{ backgroundColor: c.ivory, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34, maxHeight: "70%" }}>
          <Text style={{ fontFamily: serif, fontSize: 22, color: c.ink }}>Share with a business</Text>
          <Text style={{ color: c.stone, fontSize: 12, marginTop: 2 }}>Choose one of your upcoming bookings. Only that business's team sees it, and only for that booking.</Text>
          {bookings === null ? <ActivityIndicator style={{ margin: 24 }} /> : bookings.length === 0 ? <Notice>You have no upcoming bookings. Book a professional first, then share this design with them.</Notice> : (
            <ScrollView style={{ marginTop: 8 }}>
              {bookings.map((b) => (
                <Pressable key={b.id} onPress={() => share(b)} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
                  <Text style={{ color: c.ink, fontSize: 16 }}>{b.business?.name ?? "Business"}</Text>
                  <Text style={{ color: c.stone, fontSize: 12 }}>{b.service?.name ?? "Appointment"} · {new Date(b.starts_at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}</Text>
                </Pressable>))}
            </ScrollView>)}
        </View>
      </Modal>
    </SafeAreaView>);
}
