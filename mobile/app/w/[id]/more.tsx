import { useRouter } from "expo-router";
import { ArrowLeftRight, LogOut } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";
import { Badge, Button, Card, Group, Input, Loading, Notice, Page, PageTitle, Row, SectionLabel, sp } from "../../../src/components/biz";
import { buildNav } from "../../../src/components/workspace-nav";
import { formatHM, formatManilaDateTime, formatPHP, manilaToISO } from "../../../src/config/locale";
import { cancelTimeOff, fetchMyServices, fetchMyWeeklyHours, fetchStaffProfile, fetchTimeOff, requestToLeave, requestTimeOff, saveStaffProfile } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const IN_TABS = new Set(["overview", "calendar", "bookings", "customers"]);

function ManagerMenu() {
  const { ws } = useWorkspace();
  const router = useRouter();
  const sections = buildNav(ws).map((s) => ({ ...s, items: s.items.filter((i) => !IN_TABS.has(i.key)) })).filter((s) => s.items.length > 0);
  return (
    <Page>
      <PageTitle title="More" subtitle={ws.name} />
      {sections.map((s) => (
        <View key={s.title} style={{ marginBottom: sp.lg }}>
          <SectionLabel>{s.title}</SectionLabel>
          <Group>{s.items.map((i, idx) => <Row key={i.key} icon={i.icon} title={i.label} right={i.soon ? <Badge label="Soon" /> : undefined} last={idx === s.items.length - 1} onPress={() => router.navigate(`/w/${ws.business_id}/${i.segment}` as never)} />)}</Group>
        </View>))}
      <Button title="Switch to Customer mode" icon={ArrowLeftRight} variant="secondary" onPress={() => router.replace("/account")} />
    </Page>
  );
}

function StaffProfile() {
  const { ws } = useWorkspace();
  const router = useRouter();
  const sid = ws.staff_id;
  const profile = useAsync(() => (sid ? fetchStaffProfile(sid) : Promise.resolve(null)), [sid]);
  const services = useAsync(() => (sid ? fetchMyServices(sid) : Promise.resolve([])), [sid]);
  const hours = useAsync(() => (sid ? fetchMyWeeklyHours(sid) : Promise.resolve([])), [sid]);
  const off = useAsync(() => fetchTimeOff(ws.business_id), [ws.business_id]);
  const [bio, setBio] = useState(""); const [spec, setSpec] = useState("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [why, setWhy] = useState("");
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();
  useEffect(() => { if (profile.data) { setBio(profile.data.bio ?? ""); setSpec(profile.data.specialties.join(", ")); } }, [profile.data]);

  async function saveProfile() {
    if (!sid) return;
    const { error } = await saveStaffProfile({ staff_id: sid, bio: bio.trim() || null, specialties: spec.split(",").map((x) => x.trim()).filter(Boolean), photo_url: profile.data?.photo_url ?? null });
    setMsg(error ? { kind: "error", text: "Couldn't save your profile." } : { kind: "info", text: "Profile saved." });
  }
  async function ask() {
    if (!YMD.test(from) || !YMD.test(to) || to < from) return setMsg({ kind: "error", text: "Use dates like 2026-12-24 (start) and 2026-12-26 (end)." });
    const r = await requestTimeOff(ws.business_id, manilaToISO(from, "00:00"), new Date(new Date(manilaToISO(to, "00:00")).getTime() + 86400000).toISOString(), why.trim());
    if (r.error) setMsg({ kind: "error", text: r.error.message.replace(/^.*?:\s*/, "") }); else { setMsg({ kind: "info", text: "Request sent. You'll be notified when it's reviewed." }); setFrom(""); setTo(""); setWhy(""); off.reload(); }
  }
  const dateOf = (iso: string) => formatManilaDateTime(iso).split(",").slice(0, 2).join(",");
  const tone = (s: string) => (s === "approved" ? "success" : s === "rejected" ? "danger" : "warning") as "success" | "danger" | "warning";

  return (
    <Page>
      <PageTitle title="My profile" subtitle={`${ws.name} · Staff member`} />
      <Text style={{ fontSize: 13, color: c.stone, marginBottom: sp.md }}>Your access is limited to your own schedule and appointments.</Text>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}

      <Card style={{ marginBottom: sp.lg }}>
        <SectionLabel>Professional profile</SectionLabel>
        <Input label="Biography" value={bio} onChangeText={setBio} multiline autoCapitalize="sentences" />
        <Input label="Specialties (comma-separated)" value={spec} onChangeText={setSpec} autoCapitalize="sentences" />
        <Button title="Save profile" variant="secondary" onPress={saveProfile} />
      </Card>

      <SectionLabel>My services</SectionLabel>
      {services.loading && !services.data ? <Loading /> : (services.data ?? []).length === 0 ? <Notice>No services are assigned to you yet. Ask your manager.</Notice> :
        <Group>{(services.data ?? []).map((s, i, arr) => <Row key={s.id} title={s.name} subtitle={`${s.duration_minutes} min`} right={<Text style={{ fontSize: 14, color: c.ink }}>{formatPHP(s.price_minor)}</Text>} last={i === arr.length - 1} />)}</Group>}

      <View style={{ marginTop: sp.lg }}><SectionLabel>My working hours</SectionLabel></View>
      <Card>
        {(hours.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>Following the business opening hours.</Text> : [1, 2, 3, 4, 5, 6, 0].map((wd) => { const h = (hours.data ?? []).find((x) => x.weekday === wd); return <View key={wd} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}><Text style={{ color: c.stone }}>{DOW[wd]}</Text><Text style={{ color: c.ink }}>{!h || h.is_closed ? "Off" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`}</Text></View>; })}
        <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.sm }}>Your manager sets your hours.</Text>
      </Card>

      <Card style={{ marginTop: sp.lg }}>
        <SectionLabel>Request time off</SectionLabel>
        <Input label="First day off (YYYY-MM-DD)" value={from} onChangeText={setFrom} />
        <Input label="Last day off (YYYY-MM-DD)" value={to} onChangeText={setTo} />
        <Input label="Reason (optional)" value={why} onChangeText={setWhy} autoCapitalize="sentences" />
        <Button title="Send request" onPress={ask} />
      </Card>
      {(off.data ?? []).map((r) => (
        <Card key={r.id} style={{ marginTop: sp.sm }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ fontSize: 14, color: c.ink, flex: 1 }}>{dateOf(r.starts_at)} to {dateOf(new Date(new Date(r.ends_at).getTime() - 1000).toISOString())}</Text>
            <Badge label={r.status} tone={tone(r.status)} />
          </View>
          {r.review_note ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 4 }}>{r.review_note}</Text> : null}
          {(r.status === "pending" || r.status === "approved") && new Date(r.ends_at) > new Date() && <View style={{ marginTop: sp.sm, alignItems: "flex-start" }}><Button size="sm" variant="secondary" title="Cancel request" onPress={async () => { await cancelTimeOff(r.id); off.reload(); }} /></View>}
        </Card>))}

      <View style={{ height: sp.xl }} />
      <View style={{ gap: sp.sm }}>
        <Button title="Switch to Customer mode" icon={ArrowLeftRight} variant="secondary" onPress={() => router.replace("/account")} />
        <Button title="Ask the owner to remove me" icon={LogOut} variant="ghost" onPress={() => Alert.alert("Ask to leave this business?", "Only the owner or a manager can remove your access, so your upcoming appointments are handled properly. They'll be notified.", [{ text: "Cancel", style: "cancel" }, { text: "Send request", onPress: async () => { const r = await requestToLeave(ws.business_id); Alert.alert(r.error ? "Couldn't send" : "Request sent", r.error ? r.error.message.replace(/^.*?:\s*/, "") : "The owner has been notified."); } }])} />
      </View>
    </Page>
  );
}

export default function MoreTab() {
  const { isStaffMode } = useWorkspace();
  return isStaffMode ? <StaffProfile /> : <ManagerMenu />;
}
