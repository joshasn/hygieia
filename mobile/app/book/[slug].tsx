import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatHM, formatManilaDay, formatPHP, manilaDate } from "../../src/config/locale";
import { useAuth } from "../../src/lib/auth";
import { fetchBusiness, fetchSlots, requestBooking, type Service } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

export default function Book() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const { data, loading } = useAsync(() => fetchBusiness(String(slug)), [slug]);
  const b = data?.business;
  const [service, setService] = useState<Service>();
  const [date, setDate] = useState(manilaDate(0));
  const [slots, setSlots] = useState<string[]>();
  const [time, setTime] = useState<string>();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);

  useEffect(() => { if (!authLoading && !session) router.replace("/login"); }, [authLoading, session, router]);
  useEffect(() => {
    if (!b || !service) return;
    setSlots(undefined); setTime(undefined);
    fetchSlots(b, service, date).then(setSlots);
  }, [b, service, date]);

  if (loading || authLoading) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b || b.sample) return <View style={{ padding: 24 }}><Text>This business can&apos;t be booked.</Text></View>;

  if (done) return (
    <ScrollView contentContainerStyle={{ padding: 24 }}>
      <Stack.Screen options={{ title: "Request sent" }} />
      <Display size={32}>Request sent</Display>
      <Text style={{ color: c.stone, marginVertical: 14, lineHeight: 22 }}>{b.name} will review your request. It is not confirmed until they accept it — you can follow its status under Account → My bookings.</Text>
      <Button title="View my bookings" onPress={() => router.replace("/account")} />
    </ScrollView>);

  async function submit() {
    if (!service || !time || !session) return;
    setBusy(true); setError(undefined);
    const r = await requestBooking({ businessId: b!.id, serviceId: service.id, userId: session.user.id, dateYMD: date, timeHM: time, notes });
    setBusy(false);
    if ("error" in r) setError(r.error); else setDone(true);
  }

  const chip = (label: string, active: boolean, onPress: () => void, key = label) => (
    <Pressable key={key} onPress={onPress} style={{ paddingHorizontal: 14, height: 40, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : c.paper, marginRight: 8, marginBottom: 8 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text></Pressable>);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Book" }} />
      <Eyebrow>{b.name}</Eyebrow>
      <Display size={30}>Request a booking</Display>

      <Text style={{ marginTop: 24, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>SERVICE</Text>
      {b.services.map((s) => (
        <Pressable key={s.id} onPress={() => setService(s)} style={{ padding: 14, borderWidth: 1, borderColor: service?.id === s.id ? c.ink : c.line, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
          <View style={{ flex: 1 }}><Text>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{s.duration_minutes} min</Text></View><Text>{formatPHP(s.price_minor)}</Text>
        </Pressable>))}

      {service && <>
        <Text style={{ marginTop: 20, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>DATE (PHILIPPINE TIME)</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>{Array.from({ length: 14 }, (_, i) => manilaDate(i)).map((d) => chip(formatManilaDay(d), date === d, () => setDate(d), d))}</ScrollView>

        <Text style={{ marginTop: 12, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>TIME</Text>
        {!slots ? <ActivityIndicator /> : slots.length === 0 ? <Notice>No available times on this day. Try another date.</Notice> :
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{slots.map((t) => chip(formatHM(t), time === t, () => setTime(t), t))}</View>}

        <Text style={{ marginTop: 12, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>NOTES (OPTIONAL)</Text>
        <TextInput value={notes} onChangeText={setNotes} multiline placeholder="Anything the business should know" placeholderTextColor="#9a928a"
          style={{ minHeight: 80, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 12, textAlignVertical: "top" }} />
      </>}

      {error && <Notice kind="error">{error}</Notice>}
      <View style={{ height: 16 }} />
      <Button title={busy ? "Sending…" : "Send request"} onPress={submit} disabled={busy || !service || !time} />
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>This is a request, not a confirmed appointment. No payment is taken.</Text>
    </ScrollView>
  );
}
