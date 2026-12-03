import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../../src/components/biz";
import { HM, HoursEditor, Label, defaultHours } from "../../../src/components/forms";
import { addStaffMember, fetchAllStaff, fetchStaffSchedule, saveStaffSchedule, setStaffActive } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { RemoveProfessional } from "../../../src/components/RemoveProfessional";
import { c } from "../../../src/theme";

export default function StaffScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const staff = useAsync(() => fetchAllStaff(String(id)), [id]);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string>();
  const [hours, setHours] = useState(defaultHours());
  const [custom, setCustom] = useState(false);
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();

  async function add() {
    if (!name.trim()) return;
    const { error } = await addStaffMember(String(id), name.trim());
    if (error) setMsg({ kind: "error", text: error.message.includes("plan") ? error.message.replace(/^.*?:\s*/, "") : "Couldn't add the employee." });
    else { setName(""); setMsg({ kind: "info", text: "Added." }); staff.reload(); }
  }
  async function openSchedule(sid: string) {
    if (open === sid) return setOpen(undefined);
    const rows = await fetchStaffSchedule(sid);
    setCustom(rows.length > 0);
    setHours(rows.length ? defaultHours().map((h) => rows.find((r) => r.weekday === h.weekday) ?? h) : defaultHours());
    setOpen(sid);
  }
  async function saveSchedule() {
    if (custom) for (const h of hours) if (!h.is_closed && (!HM.test(h.opens ?? "") || !HM.test(h.closes ?? "") || h.closes! <= h.opens!)) return setMsg({ kind: "error", text: "Check the times: use HH:MM and close after opening." });
    const { error } = await saveStaffSchedule(open!, custom ? hours : null);
    setMsg(error ? { kind: "error", text: "Couldn't save the schedule." } : { kind: "info", text: custom ? "Schedule saved." : "This person now follows the business opening hours." });
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Employees" }} />
      <Eyebrow>Team</Eyebrow>
      <Display size={28}>Employees & schedules</Display>
      <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 20 }}>With employees, customers can pick a professional and each person is booked separately. Without employees, the business itself is the one calendar.</Text>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}
      {staff.loading && !staff.data ? <ActivityIndicator /> : (staff.data ?? []).map((m) => (
        <View key={m.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginBottom: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", padding: 14 }}>
            <Pressable style={{ flex: 1 }} onPress={() => openSchedule(m.id)}><Text>{m.display_name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{open === m.id ? "Hide schedule" : "Edit schedule"}</Text></Pressable>
            <Switch value={m.is_active} onValueChange={async (v) => { const { error } = await setStaffActive(m.id, v); if (error) setMsg({ kind: "error", text: error.message.replace(/^.*?:\s*/, "") }); staff.reload(); }} />
          </View>
          {open === m.id && <View style={{ padding: 14, borderTopWidth: 1, borderColor: c.line }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}><Switch value={custom} onValueChange={setCustom} /><Text style={{ marginLeft: 10, flex: 1 }}>{custom ? "Custom weekly hours" : "Follow the business opening hours"}</Text></View>
            {custom && <><Label>Working hours (Philippine time)</Label><HoursEditor hours={hours} onChange={setHours} /></>}
            <View style={{ marginTop: 10 }}><Button title="Save schedule" variant="secondary" onPress={saveSchedule} /></View>
            <RemoveProfessional staffId={m.id} name={m.display_name} businessId={String(id)} onDone={() => { setOpen(undefined); staff.reload(); }} />
          </View>}
        </View>))}
      <Input label="Add a team member" value={name} onChangeText={setName} autoCapitalize="words" placeholder="Name shown to customers" />
      <Button title="Add employee" onPress={add} />
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 10 }}>How many people you can add depends on your plan.</Text>
    </ScrollView>
  );
}
