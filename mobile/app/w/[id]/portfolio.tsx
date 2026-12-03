import { Images, Upload } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Alert, Image, Switch, Text, View } from "react-native";
import { Badge, Button, Card, EmptyState, Input, Loading, Notice, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { Chips, Label } from "../../../src/components/forms";
import { useAuth } from "../../../src/lib/auth";
import { useAsync } from "../../../src/lib/hooks";
import { deleteMine, fetchMine, saveMine, submitMine, uploadMine, withdrawMine, type MyPost } from "../../../src/lib/portfolio";
import type { Platform } from "../../../src/lib/inspiration";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const STATUS: Record<string, string> = { draft: "Draft", pending_review: "Awaiting approval", changes_requested: "Changes requested", published: "Published", rejected: "Not approved", archived: "Archived" };

function Editor({ bid, post, platform, services, onDone }: { bid: string; post: MyPost; platform: Platform[]; services: { id: string; name: string }[]; onDone: () => void }) {
  const [v, setV] = useState({ title: post.title ?? "", description: post.description ?? "", categoryId: post.platform_category_id ?? "", serviceId: post.linked_service_id ?? "", tags: post.tags.join(", "), rights: false });
  const topOf = (id: string) => { const k = platform.find((x) => x.id === id); return k?.parent_id ?? k?.id ?? ""; };
  const [top, setTop] = useState(v.categoryId ? topOf(v.categoryId) : "");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  async function save() { setBusy(true); setErr(undefined); const r = await saveMine(bid, post.id, v); setBusy(false); if (r.error) return setErr(r.error); onDone(); }
  return (
    <Card style={{ marginTop: sp.md }}>
      <Input label="Title" value={v.title} onChangeText={(x) => setV({ ...v, title: x })} autoCapitalize="sentences" />
      <Input label="Description" value={v.description} onChangeText={(x) => setV({ ...v, description: x })} multiline autoCapitalize="sentences" />
      <Label>Category (required)</Label>
      <Chips options={platform.filter((k) => !k.parent_id).map((k) => ({ value: k.id, label: k.name }))} value={top} onChange={(x) => { setTop(x); setV({ ...v, categoryId: "" }); }} />
      {top ? <><Label>Style</Label><Chips options={platform.filter((k) => k.parent_id === top).map((k) => ({ value: k.id, label: k.name }))} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x })} /></> : null}
      {services.length > 0 && <><Label>Service this is an example of</Label><Chips options={[{ value: "", label: "None" }, ...services.map((s) => ({ value: s.id, label: s.name }))]} value={v.serviceId} onChange={(x) => setV({ ...v, serviceId: x })} /></>}
      <Input label="Tags (comma separated)" value={v.tags} onChangeText={(x) => setV({ ...v, tags: x })} />
      {post.rights_confirmed_at ? <Text style={{ fontSize: 12, color: c.sage }}>Rights and consent confirmed.</Text> : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp.sm }}>
          <Switch value={v.rights} onValueChange={(x) => setV({ ...v, rights: x })} />
          <Text style={{ flex: 1, fontSize: 12, color: c.ink, lineHeight: 17 }}>I confirm this is my own work, I may share it, and any identifiable client has consented.</Text>
        </View>)}
      {err ? <Notice kind="error">{err}</Notice> : null}
      <View style={{ flexDirection: "row", gap: sp.sm }}>
        <View style={{ flex: 1 }}><Button title={busy ? "Saving" : "Save"} onPress={save} disabled={busy} /></View>
        <View style={{ flex: 1 }}><Button title="Cancel" variant="secondary" onPress={onDone} /></View>
      </View>
    </Card>);
}

/** My Portfolio: a team member's own work. Nothing is public until an owner or approver publishes it. */
export default function MyPortfolio() {
  const { ws, can } = useWorkspace(); const { session } = useAuth();
  const bid = ws.business_id, uid = session?.user.id ?? "";
  const q = useAsync(() => fetchMine(bid, uid), [bid, uid]);
  const [editing, setEditing] = useState<string | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string>();
  const run = async (f: () => Promise<{ error?: string }>) => { setBusy(true); setMsg(undefined); const r = await f(); setBusy(false); if (r.error) setMsg(r.error); else q.reload(); };

  async function add() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Photo access needed", "Allow photo access to add your work.");
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85, allowsEditing: false });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0]; run(() => uploadMine(bid, uid, { uri: a.uri, mimeType: a.mimeType }));
  }
  if (can("manage_portfolio")) return <Page><PageTitle title="My Portfolio" /><Notice>You can manage the whole gallery from Inspiration Gallery.</Notice></Page>;
  if (q.loading && !q.data) return <Page><PageTitle title="My Portfolio" /><Loading /></Page>;
  const d = q.data ?? { posts: [], platform: [], services: [] };

  return (
    <Page>
      <PageTitle title="My Portfolio" subtitle="Add photos of your finished work" />
      <Notice>Nothing is shown to customers until the owner or an approver publishes it.</Notice>
      <View style={{ marginTop: sp.md }}><Button icon={Upload} title="Add photo" onPress={add} disabled={busy} /></View>
      {msg ? <View style={{ marginTop: sp.sm }}><Notice kind="error">{msg}</Notice></View> : null}
      <View style={{ marginTop: sp.lg }}><SectionLabel>Your work ({d.posts.length})</SectionLabel></View>
      {d.posts.length === 0 ? <EmptyState icon={Images} title="No work yet" body="Add a photo, fill in the details, then submit it for approval." /> : null}
      {d.posts.map((m) => {
        const editable = m.status === "draft" || m.status === "changes_requested";
        return (
          <Card key={m.id} style={{ marginBottom: sp.md }}>
            <Image source={{ uri: m.image_url }} style={{ width: "100%", aspectRatio: 1, borderRadius: 6, backgroundColor: c.sand }} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: sp.sm, gap: sp.sm }}>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: c.ink }} numberOfLines={1}>{m.title ?? "Untitled"}</Text>
              <Badge label={STATUS[m.status] ?? m.status} tone={m.status === "published" ? "success" : m.status === "rejected" ? "danger" : "neutral"} />
            </View>
            {m.status === "published" ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{m.saves} saves by customers</Text> : null}
            {m.review?.note && (m.status === "changes_requested" || m.status === "rejected") ? <Text style={{ fontSize: 12, color: c.ink, marginTop: sp.sm, lineHeight: 17 }}>Reviewer: {m.review.note}</Text> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginTop: sp.md }}>
              {editable ? <Button size="sm" title={editing === m.id ? "Close" : "Edit details"} variant="secondary" onPress={() => setEditing(editing === m.id ? null : m.id)} /> : null}
              {editable ? <Button size="sm" title="Submit for approval" onPress={() => run(() => submitMine(m.id))} disabled={busy} /> : null}
              {m.status === "pending_review" ? <Button size="sm" title="Withdraw" variant="secondary" onPress={() => run(() => withdrawMine(bid, m.id))} disabled={busy} /> : null}
              {editable ? <Button size="sm" title="Delete" variant="danger" onPress={() => Alert.alert("Delete this photo?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => run(() => deleteMine(bid, m)) }])} disabled={busy} /> : null}
            </View>
            {editing === m.id ? <Editor bid={bid} post={m} platform={d.platform} services={d.services} onDone={() => { setEditing(null); q.reload(); }} /> : null}
          </Card>);
      })}
    </Page>
  );
}
