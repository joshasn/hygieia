import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button, Notice } from "../../src/components/ui";
import { BookingReferences } from "../../src/components/BookingReferences";
import { PreferencesForm } from "../../src/components/PreferencesForm";
import { fetchBooking } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { emptyDraft, fetchPreferences, fetchServiceCategory, savePreferences, type Draft } from "../../src/lib/preferences";
import { c } from "../../src/theme";

/** Add or change preferences for an existing booking. This never changes the service, price, duration or time. */
export default function EditPreferences() {
  const { id } = useLocalSearchParams<{ id: string }>(); const router = useRouter();
  const bk = useAsync(() => fetchBooking(String(id)), [id]);
  const [draft, setDraft] = useState<Draft>(emptyDraft()); const [category, setCategory] = useState("other"); const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [key, setKey] = useState(0);
  const b = bk.data;
  useEffect(() => {
    if (!b) return;
    (async () => {
      const [cat, p] = await Promise.all([(b.service_id ? fetchServiceCategory(b.service_id) : Promise.resolve("other")), fetchPreferences(b.id)]);
      setCategory(cat);
      if (p) setDraft({ ...emptyDraft(), styles: p.styles, options: p.options ?? {}, expectation: p.expectation, notes: p.notes ?? "" });
      setReady(true);
    })();
  }, [b?.id]);
  if (bk.loading || !ready && b) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>Booking not found.</Text></View>;
  const open = (b.status === "confirmed" || b.status === "pending_payment") && new Date(b.starts_at) > new Date();

  async function save() {
    setBusy(true); setErr(null);
    const r = await savePreferences(b!.id, draft);
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "We couldn't save your preferences. Please try again.");
    router.back();
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Preferences" }} />
      {!open && <Notice>This appointment can no longer be changed.</Notice>}
      <PreferencesForm businessId={b.business_id} businessName={b.business?.name ?? "the business"} category={category} draft={draft} onChange={setDraft} appointmentId={b.id} onAttached={() => setKey((k) => k + 1)} />
      <View key={key}><BookingReferences appointmentId={b.id} mine /></View>
      <Text style={{ color: c.stone, fontSize: 12, lineHeight: 18, marginTop: 12 }}>Need a different service? Cancel and rebook, or reschedule, from your booking page. Preferences never change your service, price or time.</Text>
      {!!err && <Notice kind="error">{err}</Notice>}
      <View style={{ gap: 10, marginTop: 16 }}>
        <Button title={busy ? "Saving..." : "Save preferences"} onPress={save} disabled={busy || !open} />
        <Button title="Cancel" variant="secondary" onPress={() => router.back()} />
      </View>
    </ScrollView>);
}
