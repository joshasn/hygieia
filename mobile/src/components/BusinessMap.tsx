import { useRouter } from "expo-router";
import { ExternalLink, LocateFixed, RefreshCw, Star } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Linking, Platform, Pressable, Text, View } from "react-native";
import MapView, { Marker, type Region } from "react-native-maps";
import { CATEGORIES } from "../config/site";
import { formatHM, formatPHP } from "../config/locale";
import { fetchNearby, type Bounds, type Filters, type NearbyItem } from "../lib/discovery";
import { DEFAULT_CENTER, distanceLabel, getCurrentPosition, type LatLng } from "../lib/location";
import { c } from "../theme";

const MAX_PINS = 60;
const toBounds = (r: Region): Bounds => ({ minLat: r.latitude - r.latitudeDelta / 2, maxLat: r.latitude + r.latitudeDelta / 2, minLng: r.longitude - r.longitudeDelta / 2, maxLng: r.longitude + r.longitudeDelta / 2 });

/** Interactive map. Loads only the businesses inside the visible area (max 60), with the same filters as List View. */
export function BusinessMap({ filters, onLocate, onLocationDenied }: { filters: Filters; onLocate: (p: LatLng) => void; onLocationDenied: () => void }) {
  const router = useRouter();
  const ref = useRef<MapView>(null);
  const start = filters.center ?? DEFAULT_CENTER;
  const [region, setRegion] = useState<Region>({ latitude: start.lat, longitude: start.lng, latitudeDelta: filters.center ? 0.08 : 0.25, longitudeDelta: filters.center ? 0.08 : 0.25 });
  const [pins, setPins] = useState<NearbyItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [stale, setStale] = useState(false);          // the map moved since the last search
  const [sel, setSel] = useState<NearbyItem | null>(null);
  const loadedFor = useRef<Region>(region);
  const filterKey = JSON.stringify({ ...filters, sort: undefined });

  const load = useCallback(async (r: Region) => {
    setLoading(true); setError(undefined);
    const res = await fetchNearby(filters, { bounds: toBounds(r), requirePin: true, limit: MAX_PINS });
    setLoading(false); setStale(false); loadedFor.current = r;
    if (res.error === "sign_in_required") { setError("Sign in to filter by availability."); setPins([]); setTotal(0); return; }
    if (res.error === "not_migrated") { setError("The map isn't set up yet for this project. Use List View for now."); setPins([]); setTotal(0); return; }
    if (res.error) { setError("Couldn't load businesses on the map. Pull to retry with Search this area."); return; }
    setPins(res.items); setTotal(res.total); setSel((s) => (s && res.items.some((i) => i.id === s.id) ? s : null));
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(loadedFor.current); }, [load]);
  // Follow a newly chosen location (Near me / area)
  const centerKey = filters.center ? `${filters.center.lat},${filters.center.lng}` : "";
  useEffect(() => { if (!filters.center) return; const r = { latitude: filters.center.lat, longitude: filters.center.lng, latitudeDelta: 0.08, longitudeDelta: 0.08 }; ref.current?.animateToRegion(r, 400); setRegion(r); load(r); }, [centerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function recenter() {
    const r = await getCurrentPosition();
    if (r.ok) onLocate(r.pos); else onLocationDenied();
  }
  const cat = (b: NearbyItem) => CATEGORIES.find((x) => x.slug === b.categorySlugs[0])?.name;
  const directions = (b: NearbyItem) => { if (!b.pin) return; const q = `${b.pin.lat},${b.pin.lng}`; Linking.openURL(Platform.OS === "ios" ? `http://maps.apple.com/?ll=${q}&q=${encodeURIComponent(b.name)}` : `geo:${q}?q=${q}(${encodeURIComponent(b.name)})`); };

  return (
    <View style={{ flex: 1 }}>
      <MapView ref={ref} style={{ flex: 1 }} initialRegion={region} showsUserLocation={filters.center?.source === "gps"} showsMyLocationButton={false} toolbarEnabled={false}
        onRegionChangeComplete={(r, g) => { setRegion(r); if (g?.isGesture !== false) setStale(true); }} onPress={() => setSel(null)}>
        {pins.filter((b) => b.pin).map((b) => (
          <Marker key={b.id} coordinate={{ latitude: b.pin!.lat, longitude: b.pin!.lng }} title={b.name} pinColor={sel?.id === b.id ? c.clay : c.ink} onPress={(e) => { e.stopPropagation?.(); setSel(b); }} />))}
      </MapView>

      <View pointerEvents="box-none" style={{ position: "absolute", top: 10, left: 0, right: 0, alignItems: "center", gap: 8 }}>
        {stale ? (
          <Pressable onPress={() => load(region)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16, backgroundColor: c.ink, borderRadius: 22 }}>
            <RefreshCw size={16} color={c.ivory} strokeWidth={1.75} /><Text style={{ color: c.ivory, fontSize: 14, fontWeight: "600" }}>Search this area</Text></Pressable>) : null}
        {loading ? <View style={{ backgroundColor: c.paper, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: c.line }}><ActivityIndicator /></View> : null}
        {error ? <View style={{ marginHorizontal: 16, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 8, padding: 12 }}><Text style={{ color: c.ink, fontSize: 13 }}>{error}</Text></View> : null}
        {!loading && !error && pins.length === 0 ? <View style={{ marginHorizontal: 16, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 8, padding: 12 }}><Text style={{ color: c.ink, fontSize: 13, lineHeight: 19 }}>No businesses with a public location here yet. Move the map, widen your filters, or switch to List View.</Text></View> : null}
        {!loading && total > MAX_PINS ? <View style={{ backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }}><Text style={{ fontSize: 12, color: c.stone }}>Showing {MAX_PINS} of {total}. Zoom in to see more.</Text></View> : null}
      </View>

      <Pressable onPress={recenter} accessibilityRole="button" accessibilityLabel="Center on my location" style={{ position: "absolute", right: 14, bottom: sel ? 214 : 24, width: 48, height: 48, borderRadius: 24, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" }}>
        <LocateFixed size={22} color={c.ink} strokeWidth={1.75} /></Pressable>

      {sel ? (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: 14, backgroundColor: c.paper, borderRadius: 10, borderWidth: 1, borderColor: c.line, padding: 12 }}>
          <View style={{ flexDirection: "row", gap: 12 }}>
            {sel.logoUrl || sel.coverUrl ? <Image source={{ uri: (sel.logoUrl ?? sel.coverUrl)! }} style={{ width: 72, height: 72, borderRadius: 8, backgroundColor: c.sand }} /> : <View style={{ width: 72, height: 72, borderRadius: 8, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: 22, color: c.stone }}>{sel.name.slice(0, 1)}</Text></View>}
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600", color: c.ink }}>{sel.name}</Text>
              <Text numberOfLines={1} style={{ fontSize: 12, color: c.stone }}>{[cat(sel), sel.city].filter(Boolean).join(" · ")}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
                {sel.reviewCount > 0 ? <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Star size={13} color={c.ink} fill={c.ink} /><Text style={{ fontSize: 12, color: c.ink }}>{sel.rating.toFixed(1)} <Text style={{ color: c.stone }}>({sel.reviewCount})</Text></Text></View> : null}
                {sel.minPriceMinor > 0 ? <Text style={{ fontSize: 12, color: c.stone }}>From {formatPHP(sel.minPriceMinor)}</Text> : null}
                {distanceLabel(sel.distanceKm) ? <Text style={{ fontSize: 12, color: c.stone }}>{distanceLabel(sel.distanceKm)}</Text> : null}
              </View>
              <Text style={{ fontSize: 12, marginTop: 4, color: sel.openNow ? "#2f6b45" : c.stone }}>{sel.openNow ? `Open now${sel.closes ? ` until ${formatHM(sel.closes)}` : ""}` : sel.opens ? `Closed now · opens ${formatHM(sel.opens)} today` : "Closed today"}</Text>
            </View>
          </View>
          {sel.visibility === "approximate" ? <Text style={{ fontSize: 11, color: c.stone, marginTop: 8 }}>Approximate location. The exact address is shared after booking.</Text> : null}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
            <Pressable onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: sel.slug } })} accessibilityRole="button" style={{ flex: 1, minHeight: 46, backgroundColor: c.ink, borderRadius: 6, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.ivory, fontWeight: "600" }}>View Business Profile</Text></Pressable>
            <Pressable onPress={() => directions(sel)} accessibilityRole="button" accessibilityLabel="Get directions" style={{ width: 46, minHeight: 46, borderWidth: 1, borderColor: c.ink, borderRadius: 6, alignItems: "center", justifyContent: "center" }}><ExternalLink size={18} color={c.ink} strokeWidth={1.75} /></Pressable>
          </View>
        </View>) : null}
    </View>
  );
}
