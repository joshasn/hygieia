import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Switch, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../../src/components/biz";
import { Chips, Label } from "../../../src/components/forms";
import { fetchBookingSettings, updateBookingSettings, type BookingSettings } from "../../../src/lib/data";
import { useAsync } from "../../../src/lib/hooks";
import { c } from "../../../src/theme";

const num = (v: string) => (v.trim() === "" ? 0 : Math.max(0, parseInt(v, 10) || 0));
function Row({ title, sub, value, onChange }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 8 }}>
    <View style={{ flex: 1, paddingRight: 12 }}><Text>{title}</Text>{sub ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{sub}</Text> : null}</View><Switch value={value} onValueChange={onChange} /></View>;
}

export default function BookingRules() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAsync(() => fetchBookingSettings(String(id)), [id]);
  const [s, setS] = useState<BookingSettings>();
  const [t, setT] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();
  useEffect(() => { if (q.data && !s) { setS(q.data); setT({
    min_notice_minutes: String(q.data.min_notice_minutes), max_advance_days: String(q.data.max_advance_days), default_buffer_before_minutes: String(q.data.default_buffer_before_minutes),
    default_buffer_after_minutes: String(q.data.default_buffer_after_minutes), deposit_value: q.data.deposit_type === "fixed" ? String(q.data.deposit_value / 100) : String(q.data.deposit_value),
    hold_minutes: String(q.data.hold_minutes), cancellation_window_hours: String(q.data.cancellation_window_hours), reschedule_window_hours: String(q.data.reschedule_window_hours) }); } }, [q.data, s]);
  if (q.loading && !s) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!s) return <View style={{ padding: 24 }}><Text>Settings not found.</Text></View>;
  const set = (p: Partial<BookingSettings>) => setS({ ...s, ...p });
  const f = (k: string, label: string, hint?: string) => <Input label={label} value={t[k] ?? ""} onChangeText={(v) => setT({ ...t, [k]: v })} keyboardType="number-pad" />;

  async function save() {
    const dep = s!.deposit_type === "fixed" ? Math.round(parseFloat(t.deposit_value || "0") * 100) : s!.deposit_type === "none" || s!.deposit_type === "full" ? 0 : num(t.deposit_value);
    const patch: Partial<BookingSettings> = {
      instant_booking_enabled: s!.instant_booking_enabled, bookings_paused: s!.bookings_paused, slot_interval_minutes: s!.slot_interval_minutes,
      min_notice_minutes: num(t.min_notice_minutes), max_advance_days: Math.max(1, num(t.max_advance_days)), default_buffer_before_minutes: num(t.default_buffer_before_minutes), default_buffer_after_minutes: num(t.default_buffer_after_minutes),
      deposit_type: s!.deposit_type, deposit_value: dep, hold_minutes: Math.min(60, Math.max(5, num(t.hold_minutes))),
      allow_customer_cancellation: s!.allow_customer_cancellation, cancellation_window_hours: num(t.cancellation_window_hours), early_cancel_refund: s!.early_cancel_refund, late_cancel_refund: s!.late_cancel_refund,
      allow_customer_reschedule: s!.allow_customer_reschedule, reschedule_window_hours: num(t.reschedule_window_hours),
    };
    const { error } = await updateBookingSettings(String(id), patch);
    setMsg(error ? { kind: "error", text: error.message.includes("check") ? "One of the values is out of range." : "Couldn't save." } : { kind: "info", text: "Saved." });
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Booking rules" }} />
      <Eyebrow>Instant booking</Eyebrow>
      <Display size={28}>Your booking rules</Display>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}
      <View style={{ height: 12 }} />
      <Row title="Accept online bookings" sub="Customers book and are confirmed automatically — you don't approve each one." value={s.instant_booking_enabled} onChange={(v) => set({ instant_booking_enabled: v })} />
      <Row title="Pause new bookings" sub="Temporarily stops customers booking. Existing bookings are kept." value={s.bookings_paused} onChange={(v) => set({ bookings_paused: v })} />

      <Label>Slot spacing (minutes)</Label>
      <Chips options={[10, 15, 20, 30, 60].map((m) => ({ value: String(m), label: `${m}` }))} value={String(s.slot_interval_minutes)} onChange={(v) => set({ slot_interval_minutes: Number(v) })} />
      {f("min_notice_minutes", "Minimum notice (minutes)")}
      {f("max_advance_days", "Book up to (days ahead)")}
      {f("default_buffer_before_minutes", "Preparation buffer before (minutes)")}
      {f("default_buffer_after_minutes", "Cleanup buffer after (minutes)")}

      <Label>Deposit</Label>
      <Chips options={[{ value: "none", label: "None" }, { value: "fixed", label: "Fixed ₱" }, { value: "percentage", label: "Percentage" }, { value: "full", label: "Full payment" }]} value={s.deposit_type} onChange={(v) => set({ deposit_type: v as BookingSettings["deposit_type"] })} />
      {(s.deposit_type === "fixed" || s.deposit_type === "percentage") && f("deposit_value", s.deposit_type === "fixed" ? "Deposit amount (₱)" : "Deposit (% of price)")}
      {s.deposit_type !== "none" && <>{f("hold_minutes", "Hold the slot while paying (5–60 minutes)")}<Notice>Deposits are collected through GCash, Maya or card once the business&apos;s payment gateway is connected. A booking with a deposit is confirmed only after the payment is verified.</Notice></>}

      <Label>Cancellation</Label>
      <Row title="Customers can cancel online" value={s.allow_customer_cancellation} onChange={(v) => set({ allow_customer_cancellation: v })} />
      {f("cancellation_window_hours", "Free-cancellation window (hours before)")}
      <Label>Deposit if cancelled before the window</Label>
      <Chips options={[{ value: "full", label: "Refund" }, { value: "none", label: "Keep" }]} value={s.early_cancel_refund} onChange={(v) => set({ early_cancel_refund: v as "full" | "none" })} />
      <Label>Deposit if cancelled inside the window</Label>
      <Chips options={[{ value: "none", label: "Keep" }, { value: "full", label: "Refund" }]} value={s.late_cancel_refund} onChange={(v) => set({ late_cancel_refund: v as "full" | "none" })} />
      <Row title="Customers can reschedule online" value={s.allow_customer_reschedule} onChange={(v) => set({ allow_customer_reschedule: v })} />
      {f("reschedule_window_hours", "Reschedule up to (hours before)")}
      <Text style={{ fontSize: 12, color: c.stone, marginBottom: 12 }}>If you cancel a booking, the customer is always refunded in full.</Text>
      <Button title="Save booking rules" onPress={save} />
    </ScrollView>
  );
}
