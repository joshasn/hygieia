import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Calendar from "expo-calendar";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { BusinessAvatar, STATUS_LABEL as CARD_LABEL, paymentSummary } from "../../src/components/BookingCard";
import { cancelBooking, fetchBooking, fetchBookingLocation, fetchBookingSettings, startCheckout, type BookingStatus } from "../../src/lib/data";
import { PreferencesSummary } from "../../src/components/PreferencesSummary";
import { AfterVisit } from "../../src/components/AfterVisit";
import { useAuth } from "../../src/lib/auth";
import { pricePaid } from "../../src/lib/history-core";
import { useAsync, useRealtime } from "../../src/lib/hooks";
import { c } from "../../src/theme";

export const STATUS_LABEL: Record<BookingStatus, string> = CARD_LABEL;

export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const q = useAsync(() => fetchBooking(String(id)), [id]);
  const policy = useAsync(async () => { const bk = await fetchBooking(String(id)); return bk ? fetchBookingSettings(bk.business_id) : null; }, [id]);
  const loc = useAsync(() => fetchBookingLocation(String(id)), [id]);
  const [now, setNow] = useState(Date.now());
  useRealtime("appointments", `id=eq.${id}`, q.reload, String(id));                 // flips to Confirmed the moment the verified payment lands
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const b = q.data;
  if (q.loading && !b) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>Booking not found.</Text></View>;

  const confirmed = b.status === "confirmed";
  const pending = b.status === "pending_payment";
  const left = b.hold_expires_at ? Math.max(0, Math.floor((new Date(b.hold_expires_at).getTime() - now) / 1000)) : 0;
  const address = loc.data?.address || [b.business?.barangay, b.business?.city_municipality].filter(Boolean).join(", ");
  const live = (confirmed || pending) && new Date(b.ends_at) > new Date();          // only upcoming bookings can be changed
  const canChange = confirmed && new Date(b.starts_at) > new Date();
  const total = b.price_minor ?? 0;
  const st = policy.data;
  const freeUntil = st ? new Date(new Date(b.starts_at).getTime() - st.cancellation_window_hours * 3600000) : null;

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
    const q = loc.data?.latitude && loc.data?.longitude ? `${loc.data.latitude},${loc.data.longitude}` : encodeURIComponent(`${bz?.name ?? ""} ${address}`);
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

  const rows: [string, string | undefined][] = [
    ["Service", `${b.service?.name ?? "—"}${b.service?.duration_minutes ? ` · ${b.service.duration_minutes} min` : ""}`],
    ["Professional", b.staff?.display_name ?? "—"],
    ["When", formatManilaDateTime(b.starts_at)],
    ["Where", address || "—"],
    ["Status", STATUS_LABEL[b.status]],
    [b.status === "completed" ? "Price paid" : "Total price", b.status === "completed" ? formatPHP(pricePaid(b)) : total ? formatPHP(total) : "—"],
    ["Deposit", b.deposit_minor > 0 ? formatPHP(b.deposit_minor) : "None required"],
    ["Paid so far", formatPHP(b.paid_minor)],
    ["Payment", paymentSummary(b)],
    ["Booking reference", b.reference],
  ];

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }}>
      <Stack.Screen options={{ title: "Booking" }} />
      {confirmed && <><Eyebrow>Booking confirmed</Eyebrow><Display size={34}>Your appointment is confirmed!</Display></>}
      {pending && <><Eyebrow>Almost there</Eyebrow><Display size={32}>Waiting for your payment</Display>
        <Notice>{left > 0 ? `Your time is held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}. It's confirmed once the payment is verified.` : "The hold is ending. If you've paid, this will update in a moment."}</Notice></>}
      {!confirmed && !pending && <><Eyebrow>Booking</Eyebrow><Display size={32}>{STATUS_LABEL[b.status]}</Display></>}

      <Pressable onPress={() => b.business && router.push({ pathname: "/b/[slug]", params: { slug: b.business.slug } })} style={{ flexDirection: "row", alignItems: "center", marginTop: 16 }}>
        <BusinessAvatar b={b.business} size={48} /><Text style={{ marginLeft: 12, fontSize: 17, flex: 1 }}>{b.business?.name}</Text><Text style={{ color: c.stone }}>View ›</Text>
      </Pressable>

      <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 16, marginTop: 14 }}>
        {rows.map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ color: c.stone }}>{k}</Text><Text style={{ flex: 1, textAlign: "right", fontWeight: k === "Booking reference" ? "700" : "400" }} selectable>{v || "—"}</Text></View>))}
      </View>
      {b.status === "completed" && !!b.notes && <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 16, marginTop: 12 }}><Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>YOUR NOTES</Text><Text style={{ lineHeight: 20 }}>{b.notes}</Text></View>}
      <PreferencesSummary appointmentId={b.id} audience="customer" onEdit={live ? () => router.push({ pathname: "/booking-preferences/[id]", params: { id: b.id } }) : undefined} />
      {b.refund_due_minor > 0 && <Notice>A refund of {formatPHP(b.refund_due_minor)} is being processed.</Notice>}

      {(b.business?.phone || b.business?.email) && (
        <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 16, marginTop: 12 }}>
          <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>CONTACT THE BUSINESS</Text>
          {b.business?.phone && <Pressable onPress={() => Linking.openURL(`tel:${b.business!.phone!.replace(/[^+\d]/g, "")}`)}><Text style={{ paddingVertical: 4, textDecorationLine: "underline" }}>Call {b.business.phone}</Text></Pressable>}
          {b.business?.email && <Pressable onPress={() => Linking.openURL(`mailto:${b.business!.email}`)}><Text style={{ paddingVertical: 4, textDecorationLine: "underline" }}>Email {b.business.email}</Text></Pressable>}
          <Text style={{ fontSize: 12, color: c.stone, marginTop: 6 }}>In-app messaging isn&apos;t available yet.</Text>
        </View>)}

      {live && st && (
        <View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>CANCELLATION & RESCHEDULING</Text>
          <Text style={{ fontSize: 13, color: c.stone, lineHeight: 19 }}>
            {st.allow_customer_cancellation ? `You can cancel until ${freeUntil ? formatManilaDateTime(freeUntil.toISOString()) : "the cancellation deadline"}${b.paid_minor > 0 ? ` and your deposit is ${st.early_cancel_refund === "full" ? "refunded" : "not refundable"}; after that it is ${st.late_cancel_refund === "full" ? "refunded" : "forfeited"}` : ""}.` : "This business doesn't allow online cancellation — please contact them."}
            {" "}{st.allow_customer_reschedule ? `You can reschedule up to ${st.reschedule_window_hours} hours before.` : "Online rescheduling isn't available for this business."}
          </Text>
        </View>)}
      {!live && (b.status === "completed" || b.status.startsWith("cancelled") || b.status === "no_show" || b.status === "refunded" || b.status === "expired") && (
        <Notice>This booking can no longer be changed.</Notice>)}

      {b.status === "completed" && session && <AfterVisit b={b} userId={session.user.id} />}
      <View style={{ gap: 10, marginTop: 18 }}>
        {pending && live && <Button title="Continue to payment" onPress={payNow} />}
        {confirmed && live && <Button title="Add to calendar" variant="secondary" onPress={addToCalendar} />}
        {(confirmed || b.status === "completed") && <Button title="Get directions" variant="secondary" onPress={directions} />}
        {canChange && st?.allow_customer_reschedule !== false && <Button title="Reschedule" variant="secondary" onPress={() => router.push({ pathname: "/reschedule/[id]", params: { id: b.id } })} />}
        {live && <Button title="Cancel booking" variant="secondary" onPress={cancel} />}
        <Button title="Back to my bookings" onPress={() => router.replace("/bookings")} />
      </View>
    </ScrollView>
  );
}
