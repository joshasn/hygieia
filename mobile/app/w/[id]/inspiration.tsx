import { Images, Plus, Trash2, Upload } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Alert, Image, Pressable, Text, View } from "react-native";
import { Badge, Button, Card, EmptyState, Input, Loading, Notice, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { Chips, Label } from "../../../src/components/forms";
import {
  addCategory, deleteCategory, deleteMedia, deleteStyle, fetchInspiration, saveStyle, setMediaPublished, setStylePublished, uploadInspirationImage, type InspCategory, type InspStyle,
} from "../../../src/lib/inspiration";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

type Services = { id: string; name: string }[];

function StyleForm({ bid, style, cats, services, onDone }: { bid: string; style?: InspStyle; cats: InspCategory[]; services: Services; onDone: () => void }) {
  const [v, setV] = useState({ name: style?.name ?? "", description: style?.description ?? "", categoryId: style?.category_id ?? "", tags: (style?.tags ?? []).join(", "), serviceIds: style?.serviceIds ?? [] });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  async function save() {
    setBusy(true); setErr(undefined);
    const r = await saveStyle(bid, style?.id ?? null, v);
    setBusy(false);
    if (r.error) return setErr(r.error);
    onDone();
  }
  return (
    <Card>
      <Input label="Style name" value={v.name} onChangeText={(x) => setV({ ...v, name: x })} placeholder="e.g. Wispy hybrid lashes" autoCapitalize="sentences" />
      <Input label="Description" value={v.description} onChangeText={(x) => setV({ ...v, description: x })} placeholder="Describe the style honestly" multiline autoCapitalize="sentences" />
      <Input label="Tags (comma separated)" value={v.tags} onChangeText={(x) => setV({ ...v, tags: x })} placeholder="natural, wispy, volume" />
      {cats.length > 0 && <><Label>Category</Label><Chips options={[{ value: "", label: "None" }, ...cats.map((k) => ({ value: k.id, label: k.name }))]} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x })} /></>}
      {services.length > 0 && <><Label>Services that deliver this style</Label>
        <Chips multi options={services.map((s) => ({ value: s.id, label: s.name }))} value={v.serviceIds} onChange={(id) => setV({ ...v, serviceIds: v.serviceIds.includes(id) ? v.serviceIds.filter((x) => x !== id) : [...v.serviceIds, id] })} /></>}
      {err ? <Notice kind="error">{err}</Notice> : null}
      <View style={{ flexDirection: "row", gap: sp.sm }}>
        <View style={{ flex: 1 }}><Button title={busy ? "Saving" : style ? "Save style" : "Add style"} onPress={save} disabled={busy} /></View>
        <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={onDone} /></View>
      </View>
    </Card>);
}

function StyleCard({ bid, style, cats, services, reload }: { bid: string; style: InspStyle; cats: InspCategory[]; services: Services; reload: () => void }) {
  const [edit, setEdit] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string>();
  const cat = cats.find((k) => k.id === style.category_id)?.name;
  const run = async (f: () => Promise<{ error?: string }>) => { setBusy(true); setMsg(undefined); const r = await f(); setBusy(false); if (r.error) setMsg(r.error); else reload(); };

  async function addPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Photo access needed", "Allow photo access to add images to this style.");
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85, allowsEditing: false });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    run(() => uploadInspirationImage(bid, style, { uri: a.uri, mimeType: a.mimeType }, "", ""));
  }
  const confirmDelete = () => Alert.alert(`Delete "${style.name}"?`, `Its ${style.media.length} image(s) will be deleted too.`, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => run(() => deleteStyle(bid, style)) }]);

  return (
    <Card style={{ marginBottom: sp.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: sp.sm }}>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: c.ink }}>{style.name}</Text>
        <Badge label={style.is_published ? "Published" : "Draft"} tone={style.is_published ? "success" : "neutral"} />
      </View>
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{[cat, style.serviceIds.length ? `${style.serviceIds.length} linked service(s)` : null, style.tags.join(" · ") || null].filter(Boolean).join(" · ") || "No details yet"}</Text>
      {style.description ? <Text style={{ fontSize: 13, color: c.ink, marginTop: sp.sm, lineHeight: 19 }}>{style.description}</Text> : null}

      {style.media.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginTop: sp.md }}>
          {style.media.map((m) => (
            <View key={m.id} style={{ width: "31%" }}>
              <Image source={{ uri: m.image_url }} accessibilityLabel={m.caption ?? style.name} style={{ width: "100%", aspectRatio: 1, borderRadius: 4, backgroundColor: c.sand, opacity: m.is_published ? 1 : 0.55 }} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                <Pressable disabled={busy} hitSlop={8} onPress={() => run(() => setMediaPublished(bid, m.id, !m.is_published))}><Text style={{ fontSize: 11, color: c.ink, textDecorationLine: "underline" }}>{m.is_published ? "Unpublish" : "Publish"}</Text></Pressable>
                <Pressable disabled={busy} hitSlop={8} accessibilityLabel="Delete image" onPress={() => Alert.alert("Delete this image?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => run(() => deleteMedia(bid, m)) }])}><Trash2 size={14} color={c.stone} /></Pressable>
              </View>
            </View>))}
        </View>)}

      {msg ? <Notice kind="error">{msg}</Notice> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginTop: sp.md }}>
        <Button size="sm" icon={Upload} title="Add photo" variant="secondary" onPress={addPhoto} disabled={busy} />
        <Button size="sm" title={style.is_published ? "Unpublish" : "Publish"} variant="secondary" onPress={() => run(() => setStylePublished(bid, style.id, !style.is_published))} disabled={busy} />
        <Button size="sm" title={edit ? "Close" : "Edit"} variant="secondary" onPress={() => setEdit(!edit)} />
        <Button size="sm" title="Delete" variant="danger" onPress={confirmDelete} disabled={busy} />
      </View>
      <Text style={{ fontSize: 11, color: c.stone, marginTop: sp.sm }}>New photos start as drafts. Customers only see what you publish. JPG, PNG or WebP, up to 5 MB.</Text>
      {edit ? <View style={{ marginTop: sp.md }}><StyleForm bid={bid} style={style} cats={cats} services={services} onDone={() => { setEdit(false); reload(); }} /></View> : null}
    </Card>);
}

export default function InspirationGallery() {
  const { ws, can } = useWorkspace();
  const bid = ws.business_id;
  const q = useAsync(() => fetchInspiration(bid), [bid]);
  const [adding, setAdding] = useState(false), [cat, setCat] = useState(""), [msg, setMsg] = useState<string>();
  if (!can("manage_portfolio")) return <Page><PageTitle title="Inspiration Gallery" /><Notice>You don&apos;t have permission to manage the inspiration gallery.</Notice></Page>;
  if (q.loading && !q.data) return <Page><PageTitle title="Inspiration Gallery" /><Loading /></Page>;
  const d = q.data ?? { categories: [], styles: [], services: [] };

  return (
    <Page>
      <PageTitle title="Inspiration Gallery" subtitle="Show only work you genuinely offer" />
      <Notice>Customers can only see what you publish here, and a style can only be linked to your own services.</Notice>

      <SectionLabel>Categories</SectionLabel>
      <Card>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginBottom: d.categories.length ? sp.md : 0 }}>
          {d.categories.map((k) => (
            <Pressable key={k.id} accessibilityLabel={`Delete category ${k.name}`} onPress={() => Alert.alert(`Delete "${k.name}"?`, "Styles in it stay, without a category.", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { const r = await deleteCategory(bid, k.id); if (r.error) setMsg(r.error); else q.reload(); } }])}
              style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, minHeight: 34 }}>
              <Text style={{ fontSize: 13, color: c.ink }}>{k.name}</Text><Trash2 size={13} color={c.stone} />
            </Pressable>))}
        </View>
        <Input label="New category" value={cat} onChangeText={setCat} placeholder="e.g. Lash styles" autoCapitalize="sentences" />
        <Button size="sm" icon={Plus} title="Add category" variant="secondary" onPress={async () => { const r = await addCategory(bid, cat); if (r.error) setMsg(r.error); else { setCat(""); setMsg(undefined); q.reload(); } }} />
      </Card>
      {msg ? <Notice kind="error">{msg}</Notice> : null}

      <View style={{ marginTop: sp.lg }}><SectionLabel right={!adding ? <Button size="sm" icon={Plus} title="Add style" onPress={() => setAdding(true)} /> : undefined}>Styles ({d.styles.length})</SectionLabel></View>
      {adding ? <StyleForm bid={bid} cats={d.categories} services={d.services} onDone={() => { setAdding(false); q.reload(); }} /> : null}
      {d.styles.length === 0 && !adding ? <EmptyState icon={Images} title="No styles yet" body="Add a style, then upload photos of your real work. Nothing is shown to customers until you publish it." /> : null}
      <View style={{ marginTop: sp.sm }}>{d.styles.map((s) => <StyleCard key={s.id} bid={bid} style={s} cats={d.categories} services={d.services} reload={q.reload} />)}</View>
    </Page>
  );
}
