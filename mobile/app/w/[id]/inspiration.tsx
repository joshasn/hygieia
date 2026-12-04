import { Images, Plus, Trash2, Upload } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Alert, Image, Pressable, Switch, Text, View } from "react-native";
import { Badge, Button, Card, EmptyState, Input, Loading, Notice, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { Chips, Label } from "../../../src/components/forms";
import {
  addCategory, deleteCategory, deleteMedia, deleteStyle, fetchInspiration, savePostDetails, saveStyle, setPostStatus, setStylePublished, uploadInspirationImage, type InspCategory, type InspMedia, type InspStyle, type Platform,
} from "../../../src/lib/inspiration";
import { PostInsights } from "../../../src/components/PostInsights";
import { useAsync } from "../../../src/lib/hooks";
import { fetchPending, reviewMine, type Pending } from "../../../src/lib/portfolio";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

type Services = { id: string; name: string }[];

function Queue({ items, reload }: { items: Pending[]; reload: () => void }) {
  const [note, setNote] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const decide = async (id: string, d: "approve" | "reject" | "request_changes") => { setBusy(true); setErr(undefined); const r = await reviewMine(id, d, note[id] ?? ""); setBusy(false); if (r.error) setErr(r.error); else reload(); };
  if (!items.length) return <Notice>Nothing is waiting for approval.</Notice>;
  return (
    <View>
      {err ? <Notice kind="error">{err}</Notice> : null}
      {items.map((m) => (
        <Card key={m.id} style={{ marginBottom: sp.md }}>
          <Image source={{ uri: m.image_url }} style={{ width: "100%", aspectRatio: 1, borderRadius: 6, backgroundColor: c.sand }} />
          <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink, marginTop: sp.sm }}>{m.title ?? "Untitled"}</Text>
          <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{[m.artist ? `By ${m.artist}` : null, m.category, m.service].filter(Boolean).join(" · ")}</Text>
          {m.description ? <Text style={{ fontSize: 13, color: c.ink, marginTop: sp.sm, lineHeight: 19 }}>{m.description}</Text> : null}
          <Input label="Note to the team member" value={note[m.id] ?? ""} onChangeText={(x) => setNote({ ...note, [m.id]: x })} placeholder="Required to reject or request changes" autoCapitalize="sentences" />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm }}>
            <Button size="sm" title="Approve and publish" onPress={() => decide(m.id, "approve")} disabled={busy} />
            <Button size="sm" title="Request changes" variant="secondary" onPress={() => decide(m.id, "request_changes")} disabled={busy} />
            <Button size="sm" title="Reject" variant="danger" onPress={() => decide(m.id, "reject")} disabled={busy} />
          </View>
        </Card>))}
    </View>);
}

function PostEditor({ bid, m, platform, services, onDone }: { bid: string; m: InspMedia; platform: Platform[]; services: Services; onDone: () => void }) {
  const [v, setV] = useState({ title: m.title ?? "", description: m.description ?? "", categoryId: m.platform_category_id ?? "", serviceId: m.linked_service_id ?? "", tags: m.tags.join(", "), rights: false });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const tops = platform.filter((k) => !k.parent_id);
  const topOf = (id: string) => { const k = platform.find((x) => x.id === id); return k?.parent_id ?? k?.id ?? ""; };
  const [top, setTop] = useState(v.categoryId ? topOf(v.categoryId) : "");
  async function save() { setBusy(true); setErr(undefined); const r = await savePostDetails(bid, m.id, v); setBusy(false); if (r.error) return setErr(r.error); onDone(); }
  return (
    <Card style={{ marginTop: sp.md }}>
      <Input label="Title (shown to customers)" value={v.title} onChangeText={(x) => setV({ ...v, title: x })} autoCapitalize="sentences" />
      <Input label="Description" value={v.description} onChangeText={(x) => setV({ ...v, description: x })} multiline autoCapitalize="sentences" />
      <Label>Category (required to publish)</Label>
      <Chips options={tops.map((k) => ({ value: k.id, label: k.name }))} value={top} onChange={(x) => { setTop(x); setV({ ...v, categoryId: "" }); }} />
      {top ? <><Label>Style</Label><Chips options={platform.filter((k) => k.parent_id === top).map((k) => ({ value: k.id, label: k.name }))} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x })} /></> : null}
      {services.length > 0 && <><Label>Linked service (price and duration come from it)</Label><Chips options={[{ value: "", label: "None" }, ...services.map((s) => ({ value: s.id, label: s.name }))]} value={v.serviceId} onChange={(x) => setV({ ...v, serviceId: x })} /></>}
      <Input label="Tags (comma separated)" value={v.tags} onChangeText={(x) => setV({ ...v, tags: x })} />
      {m.rights_confirmed_at ? <Text style={{ fontSize: 12, color: c.sage }}>Rights and consent confirmed on {new Date(m.rights_confirmed_at).toLocaleDateString("en-PH")}.</Text> : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp.sm }}>
          <Switch value={v.rights} onValueChange={(x) => setV({ ...v, rights: x })} />
          <Text style={{ flex: 1, fontSize: 12, color: c.ink, lineHeight: 17 }}>I confirm this is my business&apos;s own work, I have the right to publish this photo, and any identifiable client has consented.</Text>
        </View>)}
      {err ? <Notice kind="error">{err}</Notice> : null}
      <View style={{ flexDirection: "row", gap: sp.sm }}>
        <View style={{ flex: 1 }}><Button title={busy ? "Saving" : "Save details"} onPress={save} disabled={busy} /></View>
        <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={onDone} /></View>
      </View>
    </Card>);
}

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

function StyleCard({ bid, style, cats, services, platform, reload }: { bid: string; style: InspStyle; cats: InspCategory[]; services: Services; platform: Platform[]; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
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
              <Image source={{ uri: m.image_url }} accessibilityLabel={m.caption ?? style.name} style={{ width: "100%", aspectRatio: 1, borderRadius: 4, backgroundColor: c.sand, opacity: m.status === "published" ? 1 : 0.55 }} />
              <Text style={{ fontSize: 10, color: m.status === "published" ? c.sage : c.stone, marginTop: 2 }} numberOfLines={1}>{m.title ?? "Untitled"} · {m.status === "published" ? "Published" : m.status === "archived" ? "Archived" : m.status === "pending_review" ? "Awaiting approval" : "Draft"}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 6, marginTop: 4 }}>
                <Pressable disabled={busy} hitSlop={8} onPress={() => setEditing(editing === m.id ? null : m.id)}><Text style={{ fontSize: 11, color: c.ink, textDecorationLine: "underline" }}>Details</Text></Pressable>
                <Pressable disabled={busy} hitSlop={8} onPress={() => run(() => setPostStatus(bid, m.id, m.status === "published" ? "draft" : m.status === "archived" ? "draft" : "published"))}><Text style={{ fontSize: 11, color: c.ink, textDecorationLine: "underline" }}>{m.status === "published" ? "Unpublish" : m.status === "archived" ? "Restore" : "Publish"}</Text></Pressable>
                {m.status !== "archived" && m.status !== "pending_review" && (
                  <Pressable disabled={busy} hitSlop={8} accessibilityLabel="Archive image" onPress={() => {
                    const go = () => run(() => setPostStatus(bid, m.id, "archived"));
                    if (m.status === "published") Alert.alert("Archive this image?", "Customers will stop seeing it. You can restore it later.", [{ text: "Cancel", style: "cancel" }, { text: "Archive", onPress: go }]); else go();
                  }}><Text style={{ fontSize: 11, color: c.ink, textDecorationLine: "underline" }}>Archive</Text></Pressable>)}
                <Pressable disabled={busy} hitSlop={8} accessibilityLabel="Delete image" onPress={() => Alert.alert("Delete this image?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => run(() => deleteMedia(bid, m)) }])}><Trash2 size={14} color={c.stone} /></Pressable>
              </View>
            </View>))}
        </View>)}

      {editing ? style.media.filter((m) => m.id === editing).map((m) => <PostEditor key={m.id} bid={bid} m={m} platform={platform} services={services} onDone={() => { setEditing(null); reload(); }} />) : null}
      {msg ? <Notice kind="error">{msg}</Notice> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginTop: sp.md }}>
        <Button size="sm" icon={Upload} title="Add photo" variant="secondary" onPress={addPhoto} disabled={busy} />
        <Button size="sm" title={style.is_published ? "Unpublish" : "Publish"} variant="secondary" onPress={() => run(() => setStylePublished(bid, style.id, !style.is_published))} disabled={busy} />
        <Button size="sm" title={edit ? "Close" : "Edit"} variant="secondary" onPress={() => setEdit(!edit)} />
        <Button size="sm" title="Delete" variant="danger" onPress={confirmDelete} disabled={busy} />
      </View>
      <Text style={{ fontSize: 11, color: c.stone, marginTop: sp.sm }}>New photos start as drafts. Tap Details on a photo to add a title and category and confirm your rights, then publish. Archive hides a photo without deleting it; Restore brings it back as a draft. Customers only see what you publish. JPG, PNG or WebP, up to 5 MB.</Text>
      {edit ? <View style={{ marginTop: sp.md }}><StyleForm bid={bid} style={style} cats={cats} services={services} onDone={() => { setEdit(false); reload(); }} /></View> : null}
    </Card>);
}

export default function InspirationGallery() {
  const { ws, can } = useWorkspace();
  const bid = ws.business_id;
  const q = useAsync(() => fetchInspiration(bid), [bid]);
  const pend = useAsync(() => fetchPending(bid), [bid]);
  const [adding, setAdding] = useState(false), [cat, setCat] = useState(""), [msg, setMsg] = useState<string>();
  if (!can("manage_portfolio")) return <Page><PageTitle title="Inspiration Gallery" /><Notice>You don&apos;t have permission to manage the inspiration gallery.</Notice></Page>;
  if (q.loading && !q.data) return <Page><PageTitle title="Inspiration Gallery" /><Loading /></Page>;
  const d = q.data ?? { categories: [], styles: [], services: [], platform: [] };

  return (
    <Page>
      <PageTitle title="Inspiration Gallery" subtitle="Show only work you genuinely offer" />
      <Notice>Customers can only see what you publish here, and a style can only be linked to your own services.</Notice>

      <PostInsights businessId={bid} />

      <View style={{ marginTop: sp.lg }}><SectionLabel>Awaiting approval ({pend.data?.length ?? 0})</SectionLabel></View>
      <Queue items={pend.data ?? []} reload={() => { pend.reload(); q.reload(); }} />

      <View style={{ marginTop: sp.lg }}><SectionLabel>Categories</SectionLabel></View>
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
      <View style={{ marginTop: sp.sm }}>{d.styles.map((s) => <StyleCard key={s.id} bid={bid} style={s} cats={d.categories} services={d.services} platform={d.platform} reload={q.reload} />)}</View>
    </Page>
  );
}
