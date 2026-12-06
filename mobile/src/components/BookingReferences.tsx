import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { detachBookingReference, fetchBookingReferences } from "../lib/inspiration-browse";
import { useAsync } from "../lib/hooks";
import { c } from "../theme";

/** The looks a customer attached to one booking. The database decides who can read them (the customer, and the business team on that booking); only the customer can remove one. */
export function BookingReferences({ appointmentId, mine }: { appointmentId: string; mine?: boolean }) {
  const q = useAsync(() => fetchBookingReferences(appointmentId), [appointmentId]);
  const router = useRouter();
  const rows = q.data ?? [];
  const [big, setBig] = useState<(typeof rows)[number] | null>(null);
  // Note: AI-generated designs are the customer's concept, never work completed by this or any business.
  if (!rows.length) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>{mine ? "YOUR REFERENCE" : "CUSTOMER'S REFERENCE"}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {rows.map((r) => (
          <View key={r.id} style={{ marginRight: 10, width: 110 }}>
            <Pressable disabled={!r.url} accessibilityRole="imagebutton" accessibilityLabel="View larger" onPress={() => setBig(r)}>
              {r.url ? <Image source={{ uri: r.url }} style={{ width: 110, height: 140, backgroundColor: c.sand }} /> : <View style={{ width: 110, height: 140, backgroundColor: c.sand }} />}
            </Pressable>
            {!!r.generation_id && <Text style={{ fontSize: 10, letterSpacing: 1.5, color: c.clay, marginTop: 4 }}>AI-GENERATED</Text>}
            <Text numberOfLines={1} style={{ fontSize: 12, marginTop: 2 }}>{r.generation_title ?? r.title ?? r.reference_title ?? (r.post_id ? "Inspiration post" : "Customer photo")}</Text>
            {mine && <Pressable onPress={async () => { if (await detachBookingReference(r.id)) q.reload(); }}><Text style={{ fontSize: 12, color: c.stone, textDecorationLine: "underline" }}>Remove</Text></Pressable>}
          </View>))}
      </ScrollView>
      {mine && <Text style={{ fontSize: 12, color: c.stone, marginTop: 4 }}>Only this business can see these, for this booking.</Text>}
      <Modal visible={!!big} transparent animationType="fade" onRequestClose={() => setBig(null)}>
        <Pressable onPress={() => setBig(null)} accessibilityLabel="Close preview" style={{ flex: 1, backgroundColor: "rgba(27,24,22,0.92)", alignItems: "center", justifyContent: "center", padding: 16 }}>
          {big?.url && <Image source={{ uri: big.url }} style={{ width: "100%", height: "78%" }} resizeMode="contain" />}
          {!!big?.generation_id && <Text style={{ color: c.ivory, marginTop: 10, fontSize: 12, letterSpacing: 1.5 }}>AI-GENERATED CONCEPT</Text>}
          {!!big?.post_id && !!big.post_available && <Pressable onPress={() => { const id = big.post_id!; setBig(null); router.push({ pathname: "/inspiration/[id]", params: { id } }); }}><Text style={{ color: c.ivory, marginTop: 12, textDecorationLine: "underline" }}>View original post</Text></Pressable>}
          <Text style={{ color: c.ivory, marginTop: 14, opacity: 0.8 }}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
    </View>);
}
