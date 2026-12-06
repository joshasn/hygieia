import { useRouter } from "expo-router";
import { CalendarClock, Clock, Phone, UserRound, X } from "lucide-react-native";
import { useState } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Badge, Button, Divider, Icon, Notice, StatusBadge, radius, sp } from "./biz";
import { formatManilaDateTime, formatPHP } from "../config/locale";
import { addInternalNote, cancelBooking, fetchInternalNotes, fetchStaff, markAppointment, reassignAppointment, requestAppointmentChange, type BizAppointment } from "../lib/data";
import { PreferencesSummary } from "./PreferencesSummary";
import { useAsync } from "../lib/hooks";
import { useWorkspace } from "../lib/workspace-context";
import { c } from "../theme";

export const PAYMENT_TEXT: Record<string, string> = { none: "No payment due", pending: "Deposit pending", paid: "Deposit paid", failed: "Payment failed", refund_pending: "Refund due", refunded: "Refunded", forfeited: "Deposit kept" };
const minutes = (a: BizAppointment) => Math.round((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000);

/** Appointment details panel (bottom sheet). Actions shown are limited to this person's permissions; the database enforces them again. */
export function AppointmentSheet({ appt, onClose, onChanged }: { appt: BizAppointment | null; onClose: () => void; onChanged: () => void }) {
  const { ws, can, isStaffMode } = useWorkspace();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [change, setChange] = useState("");
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string }>();
  const open = !!appt;
  const notes = useAsync(() => (appt ? fetchInternalNotes(appt.id) : Promise.resolve([])), [appt?.id]);
  const colleagues = useAsync(() => (appt && can("manage_appointments") ? fetchStaff(ws.business_id) : Promise.resolve([])), [appt?.id]);
  if (!appt) return <Modal visible={false} transparent />;

  const confirmed = appt.status === "confirmed";
  const canMark = can("mark_appointments") || can("manage_appointments");
  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const r = await fn();
    if (r.error) setMsg({ kind: "error", text: r.error.message.replace(/^.*?:\s*/, "") }); else { setMsg({ kind: "success", text: ok }); onChanged(); }
  };
  const cancel = () => Alert.alert("Cancel this booking?", "The customer is notified and any deposit is refunded in full.", [{ text: "Keep", style: "cancel" },
    { text: "Cancel booking", style: "destructive", onPress: async () => { const r = await cancelBooking(appt.id, "Cancelled by the business"); if (!r.ok) setMsg({ kind: "error", text: r.error.replace(/^.*?:\s*/, "") }); else { onChanged(); onClose(); } } }]);

  const Field = ({ k, v }: { k: string; v: string }) => <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 }}><Text style={{ color: c.stone, fontSize: 13 }}>{k}</Text><Text style={{ fontSize: 14, flex: 1, textAlign: "right", color: c.ink }} selectable>{v}</Text></View>;

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(27,24,22,0.35)" }} onPress={onClose} accessibilityLabel="Close details" />
      <View style={{ maxHeight: "86%", backgroundColor: c.paper, borderTopLeftRadius: 12, borderTopRightRadius: 12, borderTopWidth: 1, borderColor: c.line }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: sp.lg, paddingBottom: sp.md }}>
          <View style={{ flex: 1 }}><Text style={{ fontSize: 17, fontWeight: "600", color: c.ink }}>{appt.service?.name ?? "Appointment"}</Text><Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{appt.reference}</Text></View>
          <StatusBadge status={appt.status} />
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={{ marginLeft: sp.md }}><Icon as={X} size={20} /></Pressable>
        </View>
        <Divider />
        <ScrollView contentContainerStyle={{ padding: sp.lg, paddingBottom: 40 }}>
          <Field k="When" v={formatManilaDateTime(appt.starts_at)} />
          <Field k="Duration" v={`${minutes(appt)} min`} />
          {!isStaffMode && <Field k="Professional" v={appt.staff?.display_name ?? "Unassigned"} />}
          <Field k="Customer" v={appt.customer?.full_name || "Customer"} />
          {appt.customer?.phone ? <Pressable onPress={() => Linking.openURL(`tel:${appt.customer!.phone}`)}><View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 }}><Text style={{ color: c.stone, fontSize: 13 }}>Phone</Text><Text style={{ textDecorationLine: "underline" }}>{appt.customer.phone}</Text></View></Pressable> : null}
          {can("view_financials") || can("manage_appointments") || !isStaffMode ? <>
            <Field k="Price" v={appt.price_minor ? formatPHP(appt.price_minor) : "—"} />
            <Field k="Payment" v={`${PAYMENT_TEXT[appt.payment_status] ?? appt.payment_status}${appt.paid_minor > 0 ? ` · ${formatPHP(appt.paid_minor)}` : ""}`} />
          </> : <Field k="Payment" v={PAYMENT_TEXT[appt.payment_status] ?? appt.payment_status} />}
          {appt.notes ? <Notice>{`Customer note: ${appt.notes}`}</Notice> : null}
          <PreferencesSummary appointmentId={appt.id} audience="team" startsAt={appt.starts_at} canReview={canMark} />
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

          {confirmed && canMark && (<>
            <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.8, color: c.stone, marginTop: sp.lg, marginBottom: sp.sm }}>UPDATE STATUS</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm }}>
              <Button title="Arrived" size="sm" variant="secondary" onPress={() => act(() => markAppointment(appt.id, "arrived"), "Marked as arrived.")} />
              <Button title="In progress" size="sm" variant="secondary" onPress={() => act(() => markAppointment(appt.id, "in_progress"), "Marked as in progress.")} />
              <Button title="Completed" size="sm" onPress={() => act(() => markAppointment(appt.id, "completed"), "Marked as completed.")} />
              <Button title="No show" size="sm" variant="secondary" onPress={() => act(() => markAppointment(appt.id, "no_show"), "Marked as no show.")} />
            </View></>)}

          {confirmed && (can("manage_appointments") || can("cancel_bookings")) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm, marginTop: sp.lg }}>
              {can("manage_appointments") && <Button title="Reschedule" size="sm" variant="secondary" icon={CalendarClock} onPress={() => { onClose(); router.push({ pathname: "/reschedule/[id]", params: { id: appt.id } }); }} />}
              {can("cancel_bookings") && <Button title="Cancel booking" size="sm" variant="danger" onPress={cancel} />}
            </View>)}

          {confirmed && can("manage_appointments") && (colleagues.data ?? []).filter((m) => m.id !== appt.staff_id).length > 0 && (<>
            <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.8, color: c.stone, marginTop: sp.lg, marginBottom: sp.sm }}>REASSIGN TO</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp.sm }}>
              {(colleagues.data ?? []).filter((m) => m.id !== appt.staff_id).map((m) => <Button key={m.id} title={m.display_name} size="sm" variant="secondary" icon={UserRound} onPress={() => act(() => reassignAppointment(appt.id, m.id), `Reassigned to ${m.display_name}.`)} />)}
            </View></>)}

          {confirmed && isStaffMode && (<>
            <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.8, color: c.stone, marginTop: sp.lg, marginBottom: sp.sm }}>REQUEST A CHANGE</Text>
            <TextInput value={change} onChangeText={setChange} placeholder="Tell your manager what you need" placeholderTextColor="#9a928a" style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius, minHeight: 44, paddingHorizontal: 12 }} />
            <View style={{ marginTop: sp.sm }}><Button title="Send request" size="sm" variant="secondary" disabled={!change.trim()} onPress={() => act(() => requestAppointmentChange(appt.id, "other", change.trim()), "Request sent to your manager.")} /></View></>)}

          <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.8, color: c.stone, marginTop: sp.lg, marginBottom: sp.sm }}>INTERNAL NOTES (HIDDEN FROM THE CUSTOMER)</Text>
          {(notes.data ?? []).length === 0 && <Text style={{ fontSize: 13, color: c.stone, marginBottom: sp.sm }}>No notes yet.</Text>}
          {(notes.data ?? []).map((n) => <Text key={n.id} style={{ fontSize: 13, color: c.ink, paddingVertical: 3 }}>{n.body}</Text>)}
          <TextInput value={note} onChangeText={setNote} placeholder="Add a note" placeholderTextColor="#9a928a" style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius, minHeight: 44, paddingHorizontal: 12, marginTop: sp.sm }} />
          <View style={{ marginTop: sp.sm }}><Button title="Save note" size="sm" variant="secondary" disabled={!note.trim()} onPress={async () => { const r = await addInternalNote(appt.id, note.trim()); if (r.error) setMsg({ kind: "error", text: r.error.message.replace(/^.*?:\s*/, "") }); else { setNote(""); notes.reload(); } }} /></View>
        </ScrollView>
      </View>
    </Modal>
  );
}
export { Badge, Clock, Phone };
