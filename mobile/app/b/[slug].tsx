import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Platform, ScrollView, Text, View } from "react-native";
import MapView, { Marker } from "react-native-maps";
import { fetchPublicLocation } from "../../src/lib/discovery";
import { Button, Display, Eyebrow, Notice, Photo } from "../../src/components/ui";
import { LOCALE, formatHM, formatPHP } from "../../src/config/locale";
import { fetchBookingSettings, fetchBusiness, fetchFavoriteIds, setFavorite } from "../../src/lib/data";
import { useAuth } from "../../src/lib/auth";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function BusinessProfile() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { data, loading } = useAsync(() => fetchBusiness(String(slug)), [slug]);
  const settings = useAsync(() => (data?.business && !data.business.sample ? fetchBookingSettings(data.business.id) : Promise.resolve(null)), [data?.business?.id]);
  const where = useAsync(() => (slug ? fetchPublicLocation(String(slug)) : Promise.resolve(null)), [slug]);
  const [fav, setFav] = useState(false);
  const b = data?.business;

  useEffect(() => { if (session && b && !b.sample) fetchFavoriteIds(session.user.id).then((s) => setFav(s.has(b.id))); }, [session, b]);

  if (loading) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b) return <View style={{ padding: 24 }}><Text>This business isn&apos;t available.</Text></View>;

  async function toggleFav() {
    if (!session) return router.push("/login");
    const next = !fav; setFav(next);
    const { error } = await setFavorite(session.user.id, b!.id, next);
    if (error) setFav(!next);
  }
  const minPrice = b.services.length ? Math.min(...b.services.map((s) => s.price_minor)) : 0;
  const avg = b.reviews.length ? b.reviews.reduce((a, r) => a + r.rating, 0) / b.reviews.length : 0;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      <Stack.Screen options={{ title: "" }} />
      {b.coverUrl ? <Image source={{ uri: b.coverUrl }} style={{ height: 240, width: "100%" }} /> : <Photo seed={2} height={240} label={b.sample ? "Cover image" : ""} />}
      <View style={{ padding: 20 }}>
        <Eyebrow>{[b.city, b.barangay].filter(Boolean).join(" · ")}</Eyebrow>
        <Display size={38}>{b.name}</Display>
        {b.tagline && <Text style={{ color: c.stone, marginTop: 8 }}>{b.tagline}</Text>}
        {b.reviews.length > 0 && <Text style={{ marginTop: 10, fontSize: 13 }}>★ {avg.toFixed(1)} <Text style={{ color: c.stone }}>· {b.reviews.length} reviews</Text></Text>}
        {!b.sample && <View style={{ marginTop: 12 }}><Button title={fav ? "♥ Saved" : "♡ Save"} variant="secondary" onPress={toggleFav} /></View>}
        {b.sample && <Notice>Fictional sample listing — not a real or verified business, and it can&apos;t be booked.</Notice>}
        {b.description && <Text style={{ lineHeight: 22, color: c.ink, marginTop: 16 }}>{b.description}</Text>}

        {b.portfolio.length > 0 && <>
          <View style={{ height: 32 }} /><Display size={26}>Portfolio</Display>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 }}>
            {b.portfolio.map((u) => <Image key={u} source={{ uri: u }} style={{ width: "32%", aspectRatio: 1 }} />)}
          </View></>}

        <View style={{ height: 32 }} /><Display size={26}>Services & prices</Display>
        <View style={{ marginTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          {b.services.length === 0 && <Text style={{ color: c.stone, paddingVertical: 16 }}>No services listed yet.</Text>}
          {b.services.map((s) => (
            <View key={s.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 16, borderBottomWidth: 1, borderColor: c.line }}>
              <View style={{ flex: 1 }}><Text style={{ fontSize: 15 }}>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{s.duration_minutes} min</Text></View>
              <Text style={{ fontSize: 15 }}>{formatPHP(s.price_minor)}</Text>
            </View>))}
        </View>

        {!b.sample && where.data && (where.data.lat != null && where.data.lng != null ? <>
          <View style={{ height: 32 }} /><Display size={26}>Location</Display>
          <Text style={{ color: c.stone, marginTop: 8 }}>{where.data.visibility === "approximate" ? `Approximate area: ${where.data.label ?? ""}. The exact address is shared after you book.` : where.data.address || where.data.label}</Text>
          <View style={{ height: 180, marginTop: 12, overflow: "hidden", borderWidth: 1, borderColor: c.line }}>
            <MapView style={{ flex: 1 }} scrollEnabled={false} zoomEnabled={false} pitchEnabled={false} rotateEnabled={false} toolbarEnabled={false}
              initialRegion={{ latitude: where.data.lat, longitude: where.data.lng, latitudeDelta: where.data.visibility === "approximate" ? 0.02 : 0.006, longitudeDelta: where.data.visibility === "approximate" ? 0.02 : 0.006 }}>
              <Marker coordinate={{ latitude: where.data.lat, longitude: where.data.lng }} pinColor={c.ink} />
            </MapView>
          </View>
          <View style={{ marginTop: 10 }}><Button title="Get directions" variant="secondary" onPress={() => { const q = `${where.data!.lat},${where.data!.lng}`; Linking.openURL(Platform.OS === "ios" ? `http://maps.apple.com/?ll=${q}&q=${encodeURIComponent(b.name)}` : `geo:${q}?q=${q}(${encodeURIComponent(b.name)})`); }} /></View>
        </> : where.data.visibility === "after_booking" ? <>
          <View style={{ height: 32 }} /><Display size={26}>Location</Display>
          <Text style={{ color: c.stone, marginTop: 8 }}>{[b.barangay, b.city].filter(Boolean).join(", ")}. The exact address is shared after you book.</Text></> : null)}

        {b.hours.length > 0 && <>
          <View style={{ height: 32 }} /><Display size={26}>Opening hours</Display>
          <View style={{ marginTop: 10 }}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => { const h = b.hours.find((x) => x.weekday === d);
              return <View key={d} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }}>
                <Text style={{ color: c.stone }}>{DAYS[d]}</Text><Text>{!h || h.is_closed ? "Closed" : `${formatHM(h.opens!)} – ${formatHM(h.closes!)}`}</Text></View>; })}
          </View></>}

        <View style={{ height: 32 }} /><Display size={26}>Reviews</Display>
        {b.reviews.length === 0 && <Text style={{ color: c.stone, marginTop: 10 }}>No reviews yet.</Text>}
        {b.reviews.map((r, i) => (
          <View key={i} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ fontSize: 13 }}>{"★".repeat(r.rating)}</Text>{r.body ? <Text style={{ marginTop: 6, lineHeight: 21 }}>{r.body}</Text> : null}
          </View>))}

        <View style={{ height: 28 }} />
        {minPrice > 0 && <Text style={{ fontSize: 13, color: c.stone, marginBottom: 10 }}>From {formatPHP(minPrice)} · times in {LOCALE.timezone}</Text>}
        {(() => {
          const st = settings.data;
          const why = b.sample ? "This is a fictional sample listing, so it can't be booked."
            : b.services.length === 0 ? "This business hasn't made any services available to book yet."
            : st?.bookings_paused ? "This business has paused online bookings for now."
            : st && !st.instant_booking_enabled ? "This business isn't taking online bookings right now."
            : null;
          return (
            <>
              <Button title={why ? "Booking unavailable" : "Book now"} disabled={!!why} onPress={() => router.push({ pathname: "/book/[slug]", params: { slug: b.slug } })} />
              <Text style={{ fontSize: 12, color: why ? c.stone : c.stone, marginTop: 8 }}>{why ?? "Pick a service and a time. Your appointment is confirmed instantly — no waiting for approval."}</Text>
            </>
          );
        })()}
      </View>
    </ScrollView>
  );
}
