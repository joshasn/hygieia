import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../../src/components/biz";
import { Chips, Label } from "../../../src/components/forms";
import { formatManilaDateTime, manilaDate, manilaToISO } from "../../../src/config/locale";
import { addBlockedDate, fetchAllStaff, fetchBlockedDates, removeBlockedDate } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { c } from "../../../src/theme";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export default function Blocked() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useAsync(() => fetchBlockedDates(String(id)), [id]);
  const staff = useAsync(() => fetchAllStaff(String(id)), [id]);
  const [from, setFrom] = useState(manilaDate(1));
  const [to, setTo] = useState(manilaDate(1));
  const [reason, setReason] = useState("");
  const [who, setWho] = useState<string>("all");
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();

  async function add() {
    if (!YMD.test(from) || !YMD.test(to) || to < from) return setMsg({ kind: "error", text: "Use dates like 2026-12-25, and an end date on or after the start." });
    const start = manilaToISO(from, "00:00");
    const end = new Date(new Date(manilaToISO(to, "00:00")).getTime() + 86400000).toISOString();     // whole last day
    const { error } = await addBlockedDate(String(id), start, end, reason.trim() || null, who === "all" ? null : who);
    if (error) setMsg({ kind: "error", text: "Couldn't block those dates." }); else { setMsg({ kind: "info", text: "Blocked. Customers can't book those times." }); setReason(""); list.reload(); }
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Blocked dates" }} />
      <Eyebrow>Availability</Eyebrow>
      <Display size={28}>Blocked dates & time off</Display>
      <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 20 }}>Holidays, closures and time off. Existing bookings aren&apos;t cancelled automatically.</Text>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}
      <Input label="From (YYYY-MM-DD)" value={from} onChangeText={setFrom} />
      <Input label="Until (YYYY-MM-DD)" value={to} onChangeText={setTo} />
      <Input label="Reason (optional)" value={reason} onChangeText={setReason} autoCapitalize="sentences" />
      <Label>Applies to</Label>
      <Chips options={[{ value: "all", label: "Whole business" }, ...(staff.data ?? []).map((m) => ({ value: m.id, label: m.display_name }))]} value={who} onChange={setWho} />
      <Button title="Block these dates" onPress={add} />
      <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>UPCOMING</Text>
      {list.loading && !list.data ? <ActivityIndicator /> : (list.data ?? []).length === 0 ? <Notice>Nothing blocked.</Notice> : (list.data ?? []).map((b) => (
        <View key={b.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line }}>
          <View style={{ flex: 1 }}><Text>{formatManilaDateTime(b.starts_at)} to {formatManilaDateTime(new Date(new Date(b.ends_at).getTime() - 1000).toISOString())}</Text>
            <Text style={{ fontSize: 12, color: c.stone }}>{b.reason ?? "Blocked"} · {b.staff_id ? (staff.data ?? []).find((m) => m.id === b.staff_id)?.display_name ?? "Employee" : "Whole business"}</Text></View>
          <Pressable onPress={async () => { await removeBlockedDate(b.id); list.reload(); }}><Text style={{ textDecorationLine: "underline" }}>Remove</Text></Pressable>
        </View>))}
    </ScrollView>
  );
}
