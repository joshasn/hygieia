import { useRouter } from "expo-router";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { detachBookingReference, fetchBookingReferences } from "../lib/inspiration-browse";
import { useAsync } from "../lib/hooks";
import { c } from "../theme";

/** The looks a customer attached to one booking. The database decides who can read them (the customer, and the business team on that booking); only the customer can remove one. */
export function BookingReferences({ appointmentId, mine }: { appointmentId: string; mine?: boolean }) {
  const q = useAsync(() => fetchBookingReferences(appointmentId), [appointmentId]);
  const router = useRouter();
  const rows = q.data ?? [];
  // Note: AI-generated designs are the customer's concept, never work completed by this or any business.
  if (!rows.length) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>{mine ? "YOUR REFERENCE" : "CUSTOMER'S REFERENCE"}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {rows.map((r) => (
          <View key={r.id} style={{ marginRight: 10, width: 110 }}>
            <Pressable disabled={!r.post_id || !r.post_available} onPress={() => r.post_id && router.push({ pathname: "/inspiration/[id]", params: { id: r.post_id } })}>
              {r.url ? <Image source={{ uri: r.url }} style={{ width: 110, height: 140, backgroundColor: c.sand }} /> : <View style={{ width: 110, height: 140, backgroundColor: c.sand }} />}
            </Pressable>
            {!!r.generation_id && <Text style={{ fontSize: 10, letterSpacing: 1.5, color: c.clay, marginTop: 4 }}>AI-GENERATED</Text>}
            <Text numberOfLines={1} style={{ fontSize: 12, marginTop: 2 }}>{r.generation_title ?? r.title ?? r.reference_title ?? (r.post_id ? "Inspiration post" : "Customer photo")}</Text>
            {mine && <Pressable onPress={async () => { if (await detachBookingReference(r.id)) q.reload(); }}><Text style={{ fontSize: 12, color: c.stone, textDecorationLine: "underline" }}>Remove</Text></Pressable>}
          </View>))}
      </ScrollView>
      {mine && <Text style={{ fontSize: 12, color: c.stone, marginTop: 4 }}>Only this business can see these, for this booking.</Text>}
    </View>);
}
