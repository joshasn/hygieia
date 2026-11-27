import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../src/components/ui";
import { formatHM, formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { addService, fetchBusinessAppointments, fetchBusinessInfo, fetchBusinessServices, fetchHours, saveHours, setAppointmentStatus, toggleService, updateBusinessInfo, type Hours } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={{ marginTop: 36 }}><Display size={24}>{title}</Display><View style={{ marginTop: 12 }}>{children}</View></View>;
}

export default function Workspace() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const info = useAsync(() => fetchBusinessInfo(String(id)), [id]);
  const appts = useAsync(() => fetchBusinessAppointments(String(id)), [id]);
  const services = useAsync(() => fetchBusinessServices(String(id)), [id]);
  const hoursQ = useAsync(() => fetchHours(String(id)), [id]);

  const [form, setForm] = useState({ name: "", tagline: "", description: "", city: "", barangay: "" });
  const [hours, setHours] = useState<Hours[]>(Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: "09:00", closes: "18:00", is_closed: weekday === 0 })));
  const [svc, setSvc] = useState({ name: "", price: "", minutes: "60" });
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();

  useEffect(() => { const b = info.data; if (b) setForm({ name: b.name, tagline: b.tagline ?? "", description: b.description ?? "", city: b.city_municipality ?? "", barangay: b.barangay ?? "" }); }, [info.data]);
  useEffect(() => { if (hoursQ.data?.length) setHours((cur) => cur.map((h) => hoursQ.data!.find((x) => x.weekday === h.weekday) ?? h)); }, [hoursQ.data]);

  const b = info.data;
  if (info.loading && !b) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>Workspace not found or you don&apos;t have access.</Text></View>;

  const ready = (services.data ?? []).some((s) => s.is_active) && (hoursQ.data?.length ?? 0) > 0 && !!form.city;
  const say = (kind: "info" | "error", text: string) => setMsg({ kind, text });

  async function saveProfile() {
    const { error } = await updateBusinessInfo(String(id), { name: form.name.trim(), tagline: form.tagline.trim() || null, description: form.description.trim() || null, city_municipality: form.city.trim() || null, barangay: form.barangay.trim() || null });
    error ? say("error", "Couldn't save profile.") : (say("info", "Profile saved."), info.reload());
  }
  async function saveHrs() {
    for (const h of hours) if (!h.is_closed && (!HM.test(h.opens ?? "") || !HM.test(h.closes ?? "") || h.closes! <= h.opens!)) return say("error", `Check ${DAYS[h.weekday]}: use 24-hour HH:MM and closing after opening.`);
    const { error } = await saveHours(String(id), hours.map((h) => h.is_closed ? { ...h, opens: null, closes: null } : h));
    error ? say("error", "Couldn't save hours.") : (say("info", "Opening hours saved."), hoursQ.reload());
  }
  async function newService() {
    const price = Math.round(parseFloat(svc.price) * 100), mins = parseInt(svc.minutes, 10);
    if (!svc.name.trim() || !(price >= 0) || !(mins > 0)) return say("error", "Enter a name, a price in ₱ and a duration in minutes.");
    const { error } = await addService(String(id), { name: svc.name.trim(), price_minor: price, duration_minutes: mins });
    if (error) return say("error", "Couldn't add service.");
    setSvc({ name: "", price: "", minutes: "60" }); services.reload(); say("info", "Service added.");
  }
  async function togglePublish(v: boolean) {
    if (v && !ready) return say("error", "To publish you need: a city, at least one active service, and opening hours saved.");
    const { error } = await updateBusinessInfo(String(id), { is_published: v });
    error ? say("error", "Couldn't update listing.") : info.reload();
  }
  async function act(aid: string, status: "confirmed" | "cancelled" | "completed" | "no_show") {
    const { error } = await setAppointmentStatus(aid, status);
    if (error) Alert.alert("Couldn't update", error.message.includes("no longer available") ? "That time overlaps another confirmed booking." : "Please try again."); else appts.reload();
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: b.name }} />
      <Eyebrow>Business workspace</Eyebrow>
      <Display size={32}>{b.name}</Display>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}

      <Section title="Listing">
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14 }}>
          <View style={{ flex: 1, paddingRight: 12 }}><Text>{b.is_published ? "Published" : "Not published"}</Text>
            <Text style={{ fontSize: 12, color: c.stone }}>{b.is_published ? "Visible to customers in Discover." : "Hidden until you publish."}</Text></View>
          <Switch value={b.is_published} onValueChange={togglePublish} />
        </View>
      </Section>

      <Section title="Booking requests">
        {appts.loading && !appts.data ? <ActivityIndicator /> : (appts.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>No upcoming requests.</Text> :
          (appts.data ?? []).map((a) => (
            <View key={a.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
              <Text>{a.service?.name ?? "Service removed"} · <Text style={{ color: c.stone }}>{a.status}</Text></Text>
              <Text style={{ color: c.stone, fontSize: 13, marginTop: 2 }}>{formatManilaDateTime(a.starts_at)}</Text>
              <Text style={{ fontSize: 13, marginTop: 2 }}>{a.customer?.full_name || "Customer"}{a.customer?.phone ? ` · ${a.customer.phone}` : ""}</Text>
              {a.notes ? <Text style={{ fontSize: 13, color: c.stone, marginTop: 4 }}>“{a.notes}”</Text> : null}
              <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                {a.status === "requested" && <><View><Button title="Confirm" onPress={() => act(a.id, "confirmed")} /></View><View><Button title="Decline" variant="secondary" onPress={() => act(a.id, "cancelled")} /></View></>}
                {a.status === "confirmed" && <><View><Button title="Completed" onPress={() => act(a.id, "completed")} /></View><View><Button title="No-show" variant="secondary" onPress={() => act(a.id, "no_show")} /></View></>}
              </View>
            </View>))}
      </Section>

      <Section title="Services & prices">
        {(services.data ?? []).map((s) => (
          <View key={s.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line }}>
            <View style={{ flex: 1 }}><Text>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{formatPHP(s.price_minor)} · {s.duration_minutes} min</Text></View>
            <Switch value={s.is_active} onValueChange={async (v) => { await toggleService(s.id, v); services.reload(); }} />
          </View>))}
        <View style={{ height: 14 }} />
        <Input label="New service name" value={svc.name} onChangeText={(v) => setSvc({ ...svc, name: v })} autoCapitalize="sentences" />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><Input label="Price (₱)" value={svc.price} onChangeText={(v) => setSvc({ ...svc, price: v })} keyboardType="decimal-pad" /></View>
          <View style={{ flex: 1 }}><Input label="Minutes" value={svc.minutes} onChangeText={(v) => setSvc({ ...svc, minutes: v })} keyboardType="number-pad" /></View>
        </View>
        <Button title="Add service" variant="secondary" onPress={newService} />
      </Section>

      <Section title="Opening hours (Philippine time)">
        {hours.map((h, i) => (
          <View key={h.weekday} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Text style={{ width: 84 }}>{DAYS[h.weekday].slice(0, 3)}</Text>
            <Switch value={!h.is_closed} onValueChange={(v) => setHours(hours.map((x, j) => j === i ? { ...x, is_closed: !v } : x))} />
            {h.is_closed ? <Text style={{ color: c.stone }}>Closed</Text> : <>
              <TextInput value={h.opens ?? ""} onChangeText={(v) => setHours(hours.map((x, j) => j === i ? { ...x, opens: v } : x))} placeholder="09:00" style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, width: 66, height: 38, textAlign: "center" }} />
              <Text>–</Text>
              <TextInput value={h.closes ?? ""} onChangeText={(v) => setHours(hours.map((x, j) => j === i ? { ...x, closes: v } : x))} placeholder="18:00" style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, width: 66, height: 38, textAlign: "center" }} />
              {HM.test(h.opens ?? "") && <Text style={{ fontSize: 11, color: c.stone }}>{formatHM(h.opens!)}</Text>}</>}
          </View>))}
        <Button title="Save hours" variant="secondary" onPress={saveHrs} />
      </Section>

      <Section title="Business profile">
        <Input label="Name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} autoCapitalize="words" />
        <Input label="Tagline" value={form.tagline} onChangeText={(v) => setForm({ ...form, tagline: v })} autoCapitalize="sentences" />
        <Input label="About" value={form.description} onChangeText={(v) => setForm({ ...form, description: v })} multiline autoCapitalize="sentences" />
        <Input label="City / municipality" value={form.city} onChangeText={(v) => setForm({ ...form, city: v })} autoCapitalize="words" />
        <Input label="Barangay" value={form.barangay} onChangeText={(v) => setForm({ ...form, barangay: v })} autoCapitalize="words" />
        <Button title="Save profile" onPress={saveProfile} />
        <Text style={{ fontSize: 12, color: c.stone, marginTop: 10 }}>Photo uploads and staff accounts are planned for the next phase.</Text>
      </Section>
    </ScrollView>
  );
}
