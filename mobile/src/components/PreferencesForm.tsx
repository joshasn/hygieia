import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useAuth } from "../lib/auth";
import { getItems, listBoards, listReferences, uploadReferenceWithId, type BoardItem, type Reference } from "../lib/boards";
import { attachBookingReferences } from "../lib/inspiration-browse";
import { EXPECTATIONS, MAX_IMAGES, NOTES_MAX, defFor, fetchBizOptions, fieldsFor, imageCount, type BizOption, type Draft } from "../lib/preferences";
import { listGenerations, shareWithBooking, type Generation } from "../lib/studio";
import { c, serif } from "../theme";

const R = 14;
const card = { borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: R, padding: 14, marginTop: 12 } as const;
const label = { fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 8 } as const;

function Pill({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderRadius: 20, borderWidth: 1, borderColor: on ? c.sage : c.line, backgroundColor: on ? c.sage : c.ivory, marginRight: 8, marginBottom: 8 }}>
      <Text style={{ color: on ? c.ivory : c.ink, fontSize: 13 }}>{text}</Text>
    </Pressable>);
}

/** Title block shared by the booking step and the edit screen. */
export function PreferencesHeader() {
  return (
    <View>
      <Text style={{ fontFamily: serif, fontSize: 24, color: c.ink }}>Your Appointment Preferences</Text>
      <Text style={{ color: c.stone, marginTop: 4, lineHeight: 20 }}>Let your professional know what you have in mind before your appointment.</Text>
    </View>);
}

type Source = "mine" | "saved" | "designs";

/** Reference images. In a booking draft the picks are kept until the booking exists; for an existing booking they are attached straight away. */
function ImageTray({ draft, onChange, businessName, appointmentId, onAttached }: { draft: Draft; onChange: (d: Draft) => void; businessName: string; appointmentId?: string; onAttached?: () => void }) {
  const { session } = useAuth(); const router = useRouter();
  const [open, setOpen] = useState<Source | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [refs, setRefs] = useState<Reference[]>([]); const [items, setItems] = useState<BoardItem[]>([]); const [designs, setDesigns] = useState<Generation[]>([]);
  const [added, setAdded] = useState(0);
  const used = imageCount(draft) + added, full = used >= MAX_IMAGES;

  const load = useCallback(async (s: Source) => {
    setBusy(true);
    try {
      if (s === "mine") setRefs(await listReferences());
      if (s === "designs") setDesigns((await listGenerations(30)).filter((g) => g.status === "completed" && !!g.url));
      if (s === "saved") { const boards = (await listBoards()).slice(0, 4); setItems((await Promise.all(boards.map((b) => getItems(b.id).catch(() => [] as BoardItem[])))).flat().filter((x) => x.post_id && x.available)); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(false);
  }, []);
  useEffect(() => { if (open) load(open); }, [open, load]);
  // Coming back from AI Studio: refresh the designs so a new one shows up without losing anything entered here.
  useFocusEffect(useCallback(() => { if (open === "designs") load("designs"); }, [open, load]));

  const toggle = async (kind: "ref" | "post" | "gen", id: string) => {
    setErr(null);
    const key = kind === "ref" ? "refIds" : kind === "post" ? "postIds" : "designIds";
    if (appointmentId) {
      if (full) return setErr(`You can share up to ${MAX_IMAGES} images.`);
      setBusy(true);
      try { if (kind === "gen") await shareWithBooking(appointmentId, id); else await attachBookingReferences(appointmentId, kind === "post" ? [id] : [], kind === "ref" ? [id] : []); setAdded((n) => n + 1); onAttached?.(); }
      catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
      setBusy(false); return;
    }
    const cur = draft[key], on = cur.includes(id);
    if (!on && full) return setErr(`You can share up to ${MAX_IMAGES} images.`);
    onChange({ ...draft, [key]: on ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const upload = async (camera: boolean) => {
    if (!session) return; setErr(null);
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setErr(camera ? "Camera access is needed to take a photo." : "Photo access is needed to choose a photo.");
    const r = await (camera ? ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }));
    if (r.canceled || !r.assets[0]) return;
    setBusy(true);
    const up = await uploadReferenceWithId(session.user.id, { uri: r.assets[0].uri, mimeType: r.assets[0].mimeType });
    setBusy(false);
    if (up.error || !up.id) return setErr(up.error ?? "That photo couldn't be added.");
    await toggle("ref", up.id);
    if (open === "mine") load("mine");
  };

  const thumb = (key: string, uri: string | null | undefined, on: boolean, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ marginRight: 8, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: on ? c.sage : "transparent" }}>
      {uri ? <Image accessibilityLabel="Reference image" source={{ uri }} style={{ width: 72, height: 92, backgroundColor: c.sand }} resizeMode="cover" /> : <View style={{ width: 72, height: 92, backgroundColor: c.sand }} />}
    </Pressable>);

  return (
    <View style={card}>
      <Text style={label}>REFERENCE IMAGES (OPTIONAL)</Text>
      <Text style={{ color: c.stone, fontSize: 13, lineHeight: 19 }}>Add photos that show what you like. {used}/{MAX_IMAGES} used.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10 }}>
        <Pill text="Upload a photo" on={false} onPress={() => upload(false)} />
        <Pill text="Take a photo" on={false} onPress={() => upload(true)} />
        <Pill text="My photos" on={open === "mine"} onPress={() => setOpen(open === "mine" ? null : "mine")} />
        <Pill text="Saved inspiration" on={open === "saved"} onPress={() => setOpen(open === "saved" ? null : "saved")} />
        <Pill text="My AI designs" on={open === "designs"} onPress={() => setOpen(open === "designs" ? null : "designs")} />
      </View>
      {busy && <ActivityIndicator style={{ marginVertical: 8 }} />}
      {open === "mine" && (refs.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{refs.map((r) => thumb(r.id, r.url, draft.refIds.includes(r.id), () => toggle("ref", r.id)))}</ScrollView> : !busy && <Text style={{ color: c.stone, fontSize: 13 }}>You haven&apos;t saved any photos of your own yet.</Text>)}
      {open === "saved" && (items.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{items.map((x) => thumb(x.item_id, x.signed_url ?? x.image_url, draft.postIds.includes(x.post_id!), () => toggle("post", x.post_id!)))}</ScrollView> : !busy && <Text style={{ color: c.stone, fontSize: 13 }}>Nothing saved from Inspiration yet.</Text>)}
      {open === "designs" && (<>
        {designs.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{designs.map((g) => thumb(g.id, g.url, draft.designIds.includes(g.id), () => toggle("gen", g.id)))}</ScrollView> : !busy && <Text style={{ color: c.stone, fontSize: 13 }}>No AI Studio designs yet.</Text>}
        <Pressable onPress={() => router.push("/studio")}><Text style={{ marginTop: 8, textDecorationLine: "underline", color: c.ink, fontSize: 13 }}>Create a design in AI Studio (your choices here are saved)</Text></Pressable>
        <Text style={{ color: c.stone, fontSize: 11, marginTop: 6 }}>Sharing uses the design you already made. Nothing is regenerated.</Text>
      </>)}
      {!!err && <Text accessibilityRole="alert" style={{ color: c.danger, fontSize: 13, marginTop: 8 }}>{err}</Text>}
      <View style={{ backgroundColor: c.sand, borderRadius: 10, padding: 10, marginTop: 12 }}>
        <Text style={{ color: c.stone, fontSize: 12, lineHeight: 17 }}>Your images are private. Only {businessName} and the professional assigned to this appointment can see them, and you can remove them any time before the appointment.</Text>
      </View>
    </View>);
}

/** The preferences editor. Everything is optional; nothing here changes the service, price, duration or time of a booking. */
export function PreferencesForm({ businessId, businessName, category, draft, onChange, appointmentId, onAttached, hideHeader }: {
  businessId: string; businessName: string; category: string; draft: Draft; onChange: (d: Draft) => void; appointmentId?: string; onAttached?: () => void; hideHeader?: boolean;
}) {
  const def = defFor(category);
  const [biz, setBiz] = useState<BizOption[]>([]);
  useEffect(() => { fetchBizOptions(businessId, category).then(setBiz); }, [businessId, category]);
  const fields = useMemo(() => fieldsFor(def, biz), [def, biz]);
  const setOpt = (key: string, multi: boolean | undefined, v: string) => {
    const cur = draft.options[key];
    if (multi) { const a = Array.isArray(cur) ? cur : []; onChange({ ...draft, options: { ...draft.options, [key]: a.includes(v) ? a.filter((x) => x !== v) : [...a, v] } }); }
    else onChange({ ...draft, options: { ...draft.options, [key]: cur === v ? "" : v } });
  };
  const on = (key: string, v: string) => { const cur = draft.options[key]; return Array.isArray(cur) ? cur.includes(v) : cur === v; };

  return (
    <View>
      {!hideHeader && <PreferencesHeader />}
      {def.styles.length > 0 && (
        <View style={card}>
          <Text style={label}>STYLE (CHOOSE UP TO 6)</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {def.styles.map((s) => <Pill key={s} text={s} on={draft.styles.includes(s)} onPress={() => onChange({ ...draft, styles: draft.styles.includes(s) ? draft.styles.filter((x) => x !== s) : draft.styles.length >= 6 ? draft.styles : [...draft.styles, s] })} />)}
          </View>
        </View>)}
      {fields.map((fl) => (
        <View key={fl.key} style={card}>
          <Text style={label}>{fl.label.toUpperCase()}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{fl.choices.map((ch) => <Pill key={ch} text={ch} on={on(fl.key, ch)} onPress={() => setOpt(fl.key, fl.multi, ch)} />)}</View>
        </View>))}
      <ImageTray draft={draft} onChange={onChange} businessName={businessName} appointmentId={appointmentId} onAttached={onAttached} />
      <View style={card}>
        <Text style={label}>WHAT ARE YOU HOPING FOR?</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {EXPECTATIONS.map((e) => <Pill key={e.value} text={e.label} on={draft.expectation === e.value} onPress={() => onChange({ ...draft, expectation: draft.expectation === e.value ? null : e.value })} />)}
        </View>
      </View>
      <View style={card}>
        <Text style={label}>ANYTHING ELSE YOUR PROFESSIONAL SHOULD KNOW?</Text>
        <TextInput value={draft.notes} onChangeText={(t) => onChange({ ...draft, notes: t.slice(0, NOTES_MAX) })} multiline maxLength={NOTES_MAX} textAlignVertical="top" accessibilityLabel="Anything else your professional should know"
          placeholder="Allergies, sensitivities, the occasion, what to avoid..." placeholderTextColor="#9a928a"
          style={{ minHeight: 90, borderWidth: 1, borderColor: c.line, backgroundColor: c.ivory, borderRadius: 10, padding: 12, color: c.ink, fontSize: 15, lineHeight: 21 }} />
        <Text style={{ alignSelf: "flex-end", color: c.stone, fontSize: 11, marginTop: 4 }}>{draft.notes.length}/{NOTES_MAX}</Text>
      </View>
      <Text style={{ color: c.stone, fontSize: 12, lineHeight: 18, marginTop: 10 }}>Preferences help your professional prepare. They don&apos;t change your service, price, duration or time, and {businessName} decides what it can offer.</Text>
    </View>);
}
