import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Calendar from "expo-calendar";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, Platform, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { cancelBooking, fetchBooking, startCheckout, type BookingStatus } from "../../src/lib/data";
import { useAsync, useRealtime } from "../../src/lib/hooks";
import { c } from "../../src/theme";

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending_payment: "Pending payment", confirmed: "Confirmed", completed: "Completed", cancelled_by_customer: "Cancelled by you",
  cancelled_by_business: "Cancelled by the business", no_show: "No-show", refunded: "Refunded", expired: "Expired (payment not completed)",
};
const PAY_LABEL: Record<string, string> = { none: "No payment due", pending: "Awaiting payment", paid: "Paid", failed: "Payment failed", refund_pending: "Refund on its way", refunded: "Refunded", forfeited: "Deposit not refundable" };

export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useAsync(() => fetchBooking(String(id)), [id]);
  const [now, setNow] = useState(Date.now());
  useRealtime("appointments", `id=eq.${id}`, q.reload, String(id));                 // flips to Confirmed the moment the verified payment lands
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const b = q.data;
  if (q.loading && !b) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>Booking not found.</Text></View>;

  const confirmed = b.status === "confirmed";
  const pending = b.status === "pending_payment";
  const left = b.hold_expires_at ? Math.max(0, Math.floor((new Date(b.hold_expires_at).getTime() - now) / 1000)) : 0;
  const address = [b.business?.street_address, b.business?.barangay, b.business?.city_municipality].filter(Boolean).join(", ");
  const canChange = confirmed && new Date(b.starts_at) > new Date();

  async function addToCalendar() {
    try {
      const perm = await Calendar.requestCalendarPermissionsAsync();
      if (perm.status !== "granted") return Alert.alert("Calendar access needed", "Allow calendar access to add this appointment.");
      const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      const target = (Platform.OS === "ios" ? await Calendar.getDefaultCalendarAsync() : cals.find((x) => x.allowsModifications)) ?? cals.find((x) => x.allowsModifications);
      if (!target) return Alert.alert("No calendar found", "Couldn't find a writable calendar on this phone.");
      await Calendar.createEventAsync(target.id, { title: `${b!.service?.name ?? "Appointment"} · ${b!.business?.name ?? ""}`, startDate: new Date(b!.starts_at), endDate: new Date(b!.ends_at),
        location: address || undefined, notes: `HYGIEIA booking ${b!.reference}`, timeZone: "Asia/Manila" });
      Alert.alert("Added", "The appointment is in your calendar.");
    } catch { Alert.alert("Couldn't add to calendar", "Please try again."); }
  }
  function directions() {
    const bz = b!.business;
    const q = bz?.latitude && bz?.longitude ? `${bz.latitude},${bz.longitude}` : encodeURIComponent(`${bz?.name ?? ""} ${address}`);
    Linking.openURL(Platform.OS === "ios" ? `http://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`);
  }
  async function payNow() {
    const r = await startCheckout(b!.id);
    if ("error" in r) Alert.alert("Payment unavailable", r.error === "payments_not_configured" ? "Online payment isn't available yet." : "We couldn't start the payment. Please try again.");
    else Linking.openURL(r.url);
  }
  function cancel() {
    Alert.alert("Cancel this booking?", "Your time slot will be released.", [
      { text: "Keep it", style: "cancel" },
      { text: "Cancel booking", style: "destructive", onPress: async () => {
        const r = await cancelBooking(b!.id);
        if (!r.ok) Alert.alert("Couldn't cancel", r.error.replace(/^.*?:\s*/, "")); else q.reload();
      } }]);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Stack.Screen options={{ title: "Booking" }} />
      {confirmed && <><Eyebrow>Booking confirmed</Eyebrow><Display size={34}>Your appointment is confirmed!</Display></>}
      {pending && <><Eyebrow>Almost there</Eyebrow><Display size={32}>Waiting for your payment</Display>
        <Notice>{left > 0 ? `Your time is held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}. It's confirmed once the payment is verified.` : "The hold is ending. If you've paid, this will update in a moment."}</Notice></>}
      {!confirmed && !pending && <><Eyebrow>Booking</Eyebrow><Display size={32}>{STATUS_LABEL[b.status]}</Display></>}

      <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 16, marginTop: 16 }}>
        {([["Business", b.business?.name], ["Service", b.service?.name], ["Professional", b.staff?.display_name ?? "—"], ["When", formatManilaDateTime(b.starts_at)],
           ["Where", address || "—"], ["Status", STATUS_LABEL[b.status]], ["Payment", `${PAY_LABEL[b.payment_status] ?? b.payment_status}${b.paid_minor > 0 ? ` · ${formatPHP(b.paid_minor)}` : b.deposit_minor > 0 && pending ? ` · ${formatPHP(b.deposit_minor)} due` : ""}`],
           ["Booking reference", b.reference]] as [string, string | undefined][]).map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ color: c.stone }}>{k}</Text><Text style={{ flex: 1, textAlign: "right", fontWeight: k === "Booking reference" ? "700" : "400" }} selectable>{v || "—"}</Text></View>))}
      </View>
      {b.refund_due_minor > 0 && <Notice>A refund of {formatPHP(b.refund_due_minor)} is being processed.</Notice>}

      <View style={{ gap: 10, marginTop: 18 }}>
        {pending && <Button title="Continue to payment" onPress={payNow} />}
        {confirmed && <Button title="Add to calendar" variant="secondary" onPress={addToCalendar} />}
        {(confirmed || b.status === "completed") && <Button title="Get directions" variant="secondary" onPress={directions} />}
        {canChange && <Button title="Reschedule" variant="secondary" onPress={() => router.push({ pathname: "/reschedule/[id]", params: { id: b.id } })} />}
        {(confirmed || pending) && <Button title="Cancel booking" variant="secondary" onPress={cancel} />}
        <Button title="Back to my bookings" onPress={() => router.replace("/account")} />
      </View>
    </ScrollView>
  );
}
