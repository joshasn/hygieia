import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Chips } from "../../../src/components/forms";
import { STATUS_TEXT, PAY_TEXT } from "../../../src/components/DayCalendar";
import { Button, Display, Eyebrow, Notice } from "../../../src/components/ui";
import { formatManilaDateTime } from "../../../src/config/locale";
import { addInternalNote, cancelBooking, fetchBusinessAppointments, fetchInternalNotes, fetchStaff, markAppointment, reassignAppointment, requestAppointmentChange, type BizAppointment } from "../../../src/lib/data";
import { useAsync, useRealtime } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

function Card({ a, reload }: { a: BizAppointment; reload: () => void }) {
  const { ws, can, isStaffMode } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const notes = useAsync(() => (open ? fetchInternalNotes(a.id) : Promise.resolve([])), [open, a.id]);
  const staff = useAsync(() => (open && can("manage_appointments") ? fetchStaff(ws.business_id) : Promise.resolve([])), [open]);
  const [reassignTo, setReassignTo] = useState<string>();
  const canMark = can("mark_appointments") || can("manage_appointments");
  const confirmed = a.status === "confirmed";
  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => { const r = await fn(); if (r.error) Alert.alert("Not allowed", r.error.message.replace(/^.*?:\s*/, "")); reload(); };

  return (
    <View style={{ borderWidth: 1, borderColor: confirmed ? c.ink : c.line, backgroundColor: c.paper, marginBottom: 10 }}>
      <Pressable onPress={() => setOpen(!open)} style={{ padding: 14 }}>
        <Text style={{ fontSize: 16 }}>{formatManilaDateTime(a.starts_at)}</Text>
        <Text style={{ marginTop: 3 }}>{a.service?.name ?? "Service"} · {a.customer?.full_name || "Customer"}{a.customer?.phone ? ` · ${a.customer.phone}` : ""}</Text>
        {!isStaffMode && <Text style={{ fontSize: 13, color: c.stone }}>With {a.staff?.display_name ?? "—"}</Text>}
        <Text style={{ fontSize: 12, marginTop: 4, color: confirmed ? c.sage : c.stone }}>{STATUS_TEXT[a.status]}{a.payment_status !== "none" ? ` · ${PAY_TEXT[a.payment_status] ?? a.payment_status}` : ""} · {a.reference}</Text>
        {a.notes ? <Text style={{ fontSize: 13, marginTop: 4 }}>“{a.notes}”</Text> : null}
      </Pressable>
      {open && <View style={{ padding: 14, borderTopWidth: 1, borderColor: c.line, gap: 8 }}>
        {confirmed && canMark && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button title="Arrived" variant="secondary" onPress={() => act(() => markAppointment(a.id, "arrived"))} />
          <Button title="In progress" variant="secondary" onPress={() => act(() => markAppointment(a.id, "in_progress"))} />
          <Button title="Completed" onPress={() => act(() => markAppointment(a.id, "completed"))} />
          <Button title="No-show" variant="secondary" onPress={() => act(() => markAppointment(a.id, "no_show"))} />
        </View>}
        {confirmed && can("cancel_bookings") && <Button title="Cancel booking" variant="secondary" onPress={() => Alert.alert("Cancel this booking?", "The customer is notified and any deposit is refunded.", [{ text: "Keep", style: "cancel" }, { text: "Cancel booking", style: "destructive", onPress: async () => { const r = await cancelBooking(a.id, "Cancelled by the business"); if (!r.ok) Alert.alert("Couldn't cancel", r.error.replace(/^.*?:\s*/, "")); reload(); } }])} />}
        {confirmed && can("manage_appointments") && (staff.data ?? []).length > 0 && <>
          <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginTop: 6 }}>REASSIGN TO</Text>
          <Chips options={(staff.data ?? []).filter((m) => m.id !== a.staff_id).map((m) => ({ value: m.id, label: m.display_name }))} value={reassignTo} onChange={setReassignTo} />
          {reassignTo && <Button title="Reassign" variant="secondary" onPress={() => act(() => reassignAppointment(a.id, reassignTo))} />}</>}
        {confirmed && isStaffMode && <Button title="Request a change (reschedule / reassign)" variant="secondary" onPress={() => Alert.prompt ? Alert.prompt("Request a change", "Tell your manager what you need.", async (t) => { if (t) { const r = await requestAppointmentChange(a.id, "other", t); setMsg(r.error ? r.error.message : "Request sent to your manager."); } }) : setMsg("Open this on iPhone to send a request.")} />}
        <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginTop: 6 }}>INTERNAL NOTES (NOT VISIBLE TO CUSTOMER)</Text>
        {(notes.data ?? []).map((n) => <Text key={n.id} style={{ fontSize: 13 }}>• {n.body}</Text>)}
        <TextInput value={note} onChangeText={setNote} placeholder="Add a note" placeholderTextColor="#9a928a" style={{ borderWidth: 1, borderColor: c.line, height: 42, paddingHorizontal: 10 }} />
        <Button title="Save note" variant="secondary" onPress={async () => { if (!note.trim()) return; const r = await addInternalNote(a.id, note.trim()); if (r.error) Alert.alert("Not allowed", r.error.message.replace(/^.*?:\s*/, "")); else { setNote(""); notes.reload(); } }} />
        {msg ? <Notice>{msg}</Notice> : null}
      </View>}
    </View>
  );
}

export default function BookingsTab() {
  const { ws, isStaffMode } = useWorkspace();
  const [scope, setScope] = useState<"upcoming" | "recent">("upcoming");
  const now = Date.now();
  const from = scope === "upcoming" ? new Date(now - 3600000).toISOString() : new Date(now - 30 * 86400000).toISOString();
  const to = scope === "upcoming" ? new Date(now + 30 * 86400000).toISOString() : new Date(now).toISOString();
  const q = useAsync(() => fetchBusinessAppointments(ws.business_id, from, to), [ws.business_id, scope]);
  useRealtime("appointments", `business_id=eq.${ws.business_id}`, q.reload, `bk-${ws.business_id}-${scope}`);
  const items = scope === "recent" ? [...(q.data ?? [])].reverse() : q.data ?? [];

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Eyebrow>{isStaffMode ? "My appointments" : "Bookings"}</Eyebrow>
      <Display size={28}>{isStaffMode ? "Assigned to me" : "All bookings"}</Display>
      <View style={{ height: 12 }} />
      <Chips options={[{ value: "upcoming", label: "Upcoming" }, { value: "recent", label: "Past 30 days" }]} value={scope} onChange={(v) => setScope(v as "upcoming" | "recent")} />
      {q.loading && !q.data ? <ActivityIndicator /> : items.length === 0 ? <Notice>{scope === "upcoming" ? "No upcoming appointments." : "Nothing in the last 30 days."}</Notice> : items.map((a) => <Card key={a.id} a={a} reload={q.reload} />)}
    </ScrollView>
  );
}
