import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../../src/components/ui";
import { Label } from "../../../src/components/forms";
import { formatHM, formatManilaDateTime, formatPHP, manilaToISO } from "../../../src/config/locale";
import { cancelTimeOff, fetchMyServices, fetchMyWeeklyHours, fetchStaffProfile, fetchTimeOff, requestToLeave, requestTimeOff, saveStaffProfile, postAnnouncement } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function MenuRow({ title, sub, onPress }: { title: string; sub?: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={{ padding: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
    <View style={{ flex: 1 }}><Text>{title}</Text>{sub ? <Text style={{ fontSize: 12, color: c.stone }}>{sub}</Text> : null}</View><Text style={{ color: c.stone }}>›</Text></Pressable>;
}

function OwnerMore() {
  const { ws, can } = useWorkspace();
  const router = useRouter();
  const id = ws.business_id;
  const go = (p: any) => router.push({ pathname: p, params: { id } });
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [msg, setMsg] = useState<string>();
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Eyebrow>{ws.role === "owner" ? "Owner" : "Manager"}</Eyebrow>
      <Display size={28}>More</Display>
      <View style={{ height: 14 }} />
      {can("manage_staff") || ws.role !== "staff" ? <MenuRow title="Staff management" sub="Invite, roles, permissions, services, removal" onPress={() => go("/staff-admin/[id]")} /> : null}
      {can("approve_time_off") && <MenuRow title="Time-off requests" sub="Approve or reject" onPress={() => go("/time-off/[id]")} />}
      <MenuRow title="Staff schedules" sub="Working hours and breaks" onPress={() => go("/workspace/staff/[id]")} />
      <MenuRow title="Blocked dates & holidays" onPress={() => go("/workspace/blocked/[id]")} />
      {can("manage_business_settings") && <MenuRow title="Booking rules & deposits" onPress={() => go("/workspace/rules/[id]")} />}
      {(can("manage_services") || can("manage_business_settings")) && <MenuRow title="Business profile, services & hours" onPress={() => go("/workspace/[id]")} />}
      {ws.role === "owner" && <MenuRow title="Subscription & billing" sub="Owner only" onPress={() => Alert.alert("Billing", "Plan and billing management arrives with the payment gateway integration.")} />}
      <MenuRow title="Notifications" onPress={() => router.push("/notifications")} />
      {can("manage_business_settings") && <>
        <Label>Announce to the team</Label>
        <Input label="Title" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
        <Input label="Message" value={body} onChangeText={setBody} multiline autoCapitalize="sentences" />
        {msg ? <Notice>{msg}</Notice> : null}
        <Button title="Send announcement" variant="secondary" onPress={async () => { const r = await postAnnouncement(id, title.trim(), body.trim()); setMsg(r.error ? r.error.message.replace(/^.*?:\s*/, "") : `Sent to ${r.data} team member(s).`); if (!r.error) { setTitle(""); setBody(""); } }} />
      </>}
      <View style={{ height: 18 }} />
      <Button title="Switch to personal account" variant="secondary" onPress={() => router.replace("/account")} />
    </ScrollView>
  );
}

function StaffMore() {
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

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
      <Eyebrow>My profile</Eyebrow>
      <Display size={28}>{ws.name}</Display>
      <Text style={{ color: c.stone, marginTop: 6 }}>Role: Staff member · your access is limited to your own schedule and appointments.</Text>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}

      <Label>Professional profile</Label>
      <Input label="Biography" value={bio} onChangeText={setBio} multiline autoCapitalize="sentences" />
      <Input label="Specialties (comma-separated)" value={spec} onChangeText={setSpec} autoCapitalize="sentences" />
      <Button title="Save profile" variant="secondary" onPress={saveProfile} />

      <Label>My services</Label>
      {services.loading && !services.data ? <ActivityIndicator /> : (services.data ?? []).length === 0 ? <Notice>No services are assigned to you yet. Ask your manager.</Notice> :
        (services.data ?? []).map((s) => <View key={s.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}><View><Text>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{s.duration_minutes} min</Text></View><Text>{formatPHP(s.price_minor)}</Text></View>)}

      <Label>My working hours</Label>
      {(hours.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>Following the business opening hours.</Text> : [1, 2, 3, 4, 5, 6, 0].map((wd) => { const h = (hours.data ?? []).find((x) => x.weekday === wd); return <View key={wd} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}><Text style={{ color: c.stone }}>{DOW[wd]}</Text><Text>{!h || h.is_closed ? "Off" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`}</Text></View>; })}
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 6 }}>Your manager sets your hours. Request changes by asking for time off or contacting them.</Text>

      <Label>Request time off</Label>
      <Input label="First day off (YYYY-MM-DD)" value={from} onChangeText={setFrom} />
      <Input label="Last day off (YYYY-MM-DD)" value={to} onChangeText={setTo} />
      <Input label="Reason (optional)" value={why} onChangeText={setWhy} autoCapitalize="sentences" />
      <Button title="Send request" onPress={ask} />
      {(off.data ?? []).map((r) => (
        <View key={r.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 12, marginTop: 8 }}>
          <Text>{dateOf(r.starts_at)} → {dateOf(new Date(new Date(r.ends_at).getTime() - 1000).toISOString())}</Text>
          <Text style={{ fontSize: 12, color: r.status === "approved" ? c.sage : r.status === "rejected" ? c.danger : c.stone }}>{r.status}{r.review_note ? ` · ${r.review_note}` : ""}</Text>
          {(r.status === "pending" || r.status === "approved") && new Date(r.ends_at) > new Date() && <Pressable onPress={async () => { await cancelTimeOff(r.id); off.reload(); }}><Text style={{ marginTop: 6, textDecorationLine: "underline" }}>Cancel request</Text></Pressable>}
        </View>))}

      <View style={{ height: 22 }} />
      <Button title="Notifications" variant="secondary" onPress={() => router.push("/notifications")} />
      <View style={{ height: 10 }} />
      <Button title="Switch to personal account" variant="secondary" onPress={() => router.replace("/account")} />
      <View style={{ height: 10 }} />
      <Button title="Ask the owner to remove me" variant="secondary" onPress={() => Alert.alert("Ask to leave this business?", "Only the owner or a manager can remove your access, so your upcoming appointments are handled properly. They'll be notified.", [{ text: "Cancel", style: "cancel" }, { text: "Send request", onPress: async () => { const r = await requestToLeave(ws.business_id); Alert.alert(r.error ? "Couldn't send" : "Request sent", r.error ? r.error.message.replace(/^.*?:\s*/, "") : "The owner has been notified."); } }])} />
    </ScrollView>
  );
}

export default function MoreTab() {
  const { isStaffMode } = useWorkspace();
  return isStaffMode ? <StaffMore /> : <OwnerMore />;
}
