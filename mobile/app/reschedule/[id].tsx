import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime, formatManilaDay, manilaDate } from "../../src/config/locale";
import { BOOKING_REASONS, fetchAvailableSlots, fetchBooking, rescheduleBooking, type Slot } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

const hm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const dateOf = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; };

export default function Reschedule() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useAsync(() => fetchBooking(String(id)), [id]);
  const b = q.data;
  const [date, setDate] = useState(manilaDate(0));
  const [slots, setSlots] = useState<Slot[]>();
  const [slot, setSlot] = useState<Slot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [alts, setAlts] = useState<Slot[]>([]);

  useEffect(() => { if (!b?.service_id) return; setSlots(undefined); setSlot(undefined); fetchAvailableSlots(b.business_id, b.service_id, date, b.staff_id).then(setSlots); }, [b, date]);
  const times = useMemo(() => { const m = new Map<string, Slot>(); (slots ?? []).forEach((s) => m.set(s.slot_start, s)); return [...m.values()]; }, [slots]);
  if (q.loading && !b) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>Booking not found.</Text></View>;

  async function submit() {
    if (!slot) return; setBusy(true); setError(undefined); setAlts([]);
    const r = await rescheduleBooking(b!.id, slot.slot_start, b!.staff_id);
    setBusy(false);
    if (r.error) return setError(r.error.replace(/^.*?:\s*/, ""));
    if (!r.ok) { setError(`${BOOKING_REASONS[r.reason ?? ""] ?? "We couldn't move your booking."} Your original booking is unchanged.`); setAlts(r.alternatives ?? []); return; }
    router.replace({ pathname: "/booking/[id]", params: { id: b!.id } });
  }
  const chip = (label: string, active: boolean, onPress: () => void, key = label) => (
    <Pressable key={key} onPress={onPress} style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : c.paper, marginRight: 8, marginBottom: 8 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text></Pressable>);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Stack.Screen options={{ title: "Reschedule" }} />
      <Eyebrow>{b.business?.name ?? ""}</Eyebrow>
      <Display size={30}>Pick a new time</Display>
      <Notice>Current time: {formatManilaDateTime(b.starts_at)}. Your booking stays as it is until the new time is secured.</Notice>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>{Array.from({ length: 31 }, (_, i) => manilaDate(i)).map((d) => chip(formatManilaDay(d), date === d, () => setDate(d), d))}</ScrollView>
      <View style={{ height: 10 }} />
      {!slots ? <ActivityIndicator /> : times.length === 0 ? <Notice>No times available on this day.</Notice> : <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{times.map((t) => chip(hm(t.slot_start), slot?.slot_start === t.slot_start, () => setSlot(t), t.slot_start))}</View>}
      {error && <Notice kind="error">{error}</Notice>}
      {alts.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{alts.map((a) => chip(`${formatManilaDay(dateOf(a.slot_start))} ${hm(a.slot_start)}`, false, () => { setDate(dateOf(a.slot_start)); setSlot(a); setAlts([]); setError(undefined); }, a.slot_start))}</View>}
      <View style={{ height: 12 }} />
      <Button title={busy ? "Moving…" : "Confirm new time"} onPress={submit} disabled={busy || !slot} />
    </ScrollView>
  );
}
