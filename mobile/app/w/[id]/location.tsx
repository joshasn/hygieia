import { Check, LocateFixed, Search, ShieldCheck } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Switch, Text, View } from "react-native";
import MapView, { Marker, type Region } from "react-native-maps";
import { Badge, Button, Card, Input, Loading, Notice, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { DEFAULT_CENTER, getCurrentPosition, reverseAddress, searchPlace, type LatLng } from "../../../src/lib/location";
import { supabase } from "../../../src/lib/supabase";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

type Vis = "exact" | "approximate" | "after_booking" | "hidden";
const OPTIONS: { value: Vis; title: string; body: string }[] = [
  { value: "exact", title: "Exact location visible", body: "Customers see your pin and street address on the map and your profile." },
  { value: "approximate", title: "Approximate location visible", body: "Customers see a pin within about 300 to 600 metres. The exact address is shared after booking." },
  { value: "after_booking", title: "Address shared after booking", body: "No pin on the map. Customers get the address once they have booked." },
];

export default function LocationScreen() {
  const { ws, can } = useWorkspace();
  const bid = ws.business_id;
  const owner = ws.role === "owner";
  const mapRef = useRef<MapView>(null);
  const q = useAsync(async () => { const r = await supabase.rpc("get_business_location", { p_business: bid }); return (r.data as any[] | null)?.[0] ?? null; }, [bid]);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [fields, setFields] = useState({ formatted: "", street: "", barangay: "", city: "", province: "", region: "" });
  const [vis, setVis] = useState<Vis>("hidden");
  const [home, setHome] = useState(false);
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "info" | "error" | "success"; text: string }>();
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const d = q.data; if (!d) return;
    setPin(d.latitude != null ? { lat: d.latitude, lng: d.longitude } : null);
    setFields({ formatted: d.formatted_address ?? "", street: d.street_address ?? "", barangay: d.barangay ?? "", city: d.city_municipality ?? "", province: d.province ?? "", region: d.region ?? "" });
    setVis(d.location_visibility); setHome(!!d.is_home_based); setDirty(false);
  }, [q.data]);

  const setF = (p: Partial<typeof fields>) => { setFields((cur) => ({ ...cur, ...p })); setDirty(true); };
  const region = (p: LatLng): Region => ({ latitude: p.lat, longitude: p.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  async function place(p: LatLng, fill = true) {
    setPin(p); setDirty(true); mapRef.current?.animateToRegion(region(p), 350);
    if (fill) { const a = await reverseAddress(p); if (a) setFields((cur) => ({ formatted: a.formatted || cur.formatted, street: a.street || cur.street, barangay: a.barangay || cur.barangay, city: a.city || cur.city, province: a.province || cur.province, region: a.region || cur.region })); }
  }
  async function find() {
    setBusy(true); setMsg(undefined);
    const hits = await searchPlace(term || fields.formatted || [fields.street, fields.barangay, fields.city].filter(Boolean).join(", "));
    setBusy(false);
    if (hits[0]) await place(hits[0]); else setMsg({ kind: "error", text: "We couldn't find that address. Try adding the city, or tap the map to place the pin yourself." });
  }
  async function useMine() {
    const r = await getCurrentPosition();
    if (r.ok) await place(r.pos); else setMsg({ kind: "info", text: "Location permission is off. Search for the address, or tap the map to place the pin." });
  }
  async function save(next: Vis = vis) {
    if (next !== "hidden" && next !== "after_booking" && !pin) return setMsg({ kind: "error", text: "Place a map pin first." });
    setBusy(true); setMsg(undefined);
    const { error } = await supabase.rpc("set_business_location", { p_business: bid, p_lat: pin?.lat ?? null, p_lng: pin?.lng ?? null, p_formatted: fields.formatted, p_street: fields.street, p_barangay: fields.barangay, p_city: fields.city, p_province: fields.province, p_region: fields.region, p_visibility: next, p_home_based: owner ? home : null });
    setBusy(false);
    if (error) return setMsg({ kind: "error", text: error.message.replace(/^.*?:\s*/, "") });
    setMsg({ kind: "success", text: "Location saved." }); q.reload();
  }
  function chooseVisibility(v: Vis) {
    if ((v === "exact" || v === "approximate") && home && v === "exact") {
      return Alert.alert("Show your home address?", "This is a home-based business. Choosing exact location shows your street address publicly. Approximate keeps your exact address private until a customer books.", [
        { text: "Cancel", style: "cancel" }, { text: "Use approximate", onPress: () => { setVis("approximate"); setDirty(true); } }, { text: "Show exact", style: "destructive", onPress: () => { setVis("exact"); setDirty(true); } }]);
    }
    setVis(v); setDirty(true);
  }

  if (!can("manage_business_settings")) return <Page><PageTitle title="Business Location" /><Notice>You don&apos;t have permission to manage the business location.</Notice></Page>;
  if (q.loading && !q.data) return <Page><PageTitle title="Business Location" /><Loading /></Page>;
  const d = q.data;
  const start = pin ?? DEFAULT_CENTER;

  return (
    <Page>
      <PageTitle title="Business Location" subtitle="Where customers find you on the map" right={<Badge label={d?.location_visibility === "exact" ? "Public: exact" : d?.location_visibility === "approximate" ? "Public: approximate" : d?.location_visibility === "after_booking" ? "After booking" : "Not on map"} tone={d?.location_visibility === "exact" || d?.location_visibility === "approximate" ? "success" : "neutral"} />} />
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}

      <Card>
        <SectionLabel>Address</SectionLabel>
        <Input label="Search for an address" value={term} onChangeText={setTerm} placeholder="Street, barangay, city" onSubmitEditing={find} returnKeyType="search" autoCapitalize="words" />
        <View style={{ flexDirection: "row", gap: sp.sm }}>
          <View style={{ flex: 1 }}><Button title="Find on map" icon={Search} onPress={find} disabled={busy} /></View>
          <View style={{ flex: 1 }}><Button title="My location" icon={LocateFixed} variant="secondary" onPress={useMine} disabled={busy} /></View>
        </View>
        <View style={{ height: 280, marginTop: sp.lg, borderRadius: 8, overflow: "hidden", borderWidth: 1, borderColor: c.line }}>
          <MapView ref={mapRef} style={{ flex: 1 }} initialRegion={{ latitude: start.lat, longitude: start.lng, latitudeDelta: pin ? 0.01 : 0.25, longitudeDelta: pin ? 0.01 : 0.25 }} onPress={(e) => place({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })} toolbarEnabled={false}>
            {pin ? <Marker coordinate={{ latitude: pin.lat, longitude: pin.lng }} draggable onDragEnd={(e) => place({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })} pinColor={c.ink} /> : null}
          </MapView>
        </View>
        <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.sm }}>{pin ? "Drag the pin or tap the map to adjust it." : "Search above or tap the map to place your pin."}</Text>
        <View style={{ marginTop: sp.lg }}>
          <Input label="Street address" value={fields.street} onChangeText={(v) => setF({ street: v })} autoCapitalize="words" />
          <Input label="Barangay" value={fields.barangay} onChangeText={(v) => setF({ barangay: v })} autoCapitalize="words" />
          <Input label="City / municipality" value={fields.city} onChangeText={(v) => setF({ city: v })} autoCapitalize="words" />
          <Input label="Province" value={fields.province} onChangeText={(v) => setF({ province: v })} autoCapitalize="words" />
        </View>
        {pin ? <Text style={{ fontSize: 12, color: c.stone }}>Pin: {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}</Text> : null}
      </Card>

      <View style={{ marginTop: sp.lg }}><SectionLabel>Privacy</SectionLabel></View>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp.md, marginBottom: sp.md }}>
          <ShieldCheck size={20} color={c.ink} strokeWidth={1.75} />
          <View style={{ flex: 1 }}><Text style={{ fontSize: 14, fontWeight: "600", color: c.ink }}>Home-based business</Text><Text style={{ fontSize: 12, color: c.stone }}>{owner ? "Your home address is never shown publicly unless you choose it." : "Only the owner can change this."}</Text></View>
          <Switch value={home} disabled={!owner} onValueChange={(v) => { setHome(v); setDirty(true); if (v && vis === "exact") setVis("approximate"); }} accessibilityLabel="Home-based business" />
        </View>
        {OPTIONS.map((o) => {
          const on = vis === o.value;
          return (
            <Pressable key={o.value} onPress={() => chooseVisibility(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flexDirection: "row", gap: sp.md, padding: sp.md, marginBottom: sp.sm, borderWidth: on ? 1.5 : 1, borderColor: on ? c.ink : c.line, borderRadius: 8 }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: on ? c.ink : c.line, alignItems: "center", justifyContent: "center", marginTop: 1 }}>{on ? <Check size={14} color={c.ink} strokeWidth={2.5} /> : null}</View>
              <View style={{ flex: 1 }}><Text style={{ fontSize: 14, fontWeight: "600", color: c.ink }}>{o.title}</Text><Text style={{ fontSize: 12, color: c.stone, marginTop: 2, lineHeight: 17 }}>{o.body}</Text></View>
            </Pressable>);
        })}
        {vis === "hidden" ? <Text style={{ fontSize: 12, color: c.stone }}>Not set yet. Your business doesn&apos;t appear on the map until you pick an option above.</Text> : null}
        <View style={{ marginTop: sp.md }}><Button title={busy ? "Saving" : "Save location"} onPress={() => save()} disabled={busy || !dirty} /></View>
      </Card>

      <View style={{ marginTop: sp.lg }}><SectionLabel>What customers see</SectionLabel></View>
      <Card>
        {d?.pin_lat != null ? (
          <>
            <View style={{ height: 180, borderRadius: 8, overflow: "hidden", borderWidth: 1, borderColor: c.line }}>
              <MapView style={{ flex: 1 }} scrollEnabled={false} zoomEnabled={false} pitchEnabled={false} rotateEnabled={false} toolbarEnabled={false} initialRegion={{ latitude: d.pin_lat, longitude: d.pin_lng, latitudeDelta: d.location_visibility === "approximate" ? 0.02 : 0.006, longitudeDelta: d.location_visibility === "approximate" ? 0.02 : 0.006 }}>
                <Marker coordinate={{ latitude: d.pin_lat, longitude: d.pin_lng }} pinColor={c.ink} />
              </MapView>
            </View>
            <Text style={{ fontSize: 13, color: c.ink, marginTop: sp.md, fontWeight: "600" }}>{ws.name}</Text>
            <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{d.location_visibility === "exact" ? (d.formatted_address || [d.street_address, d.barangay, d.city_municipality].filter(Boolean).join(", ")) : `Approximate area: ${[d.barangay, d.city_municipality].filter(Boolean).join(", ") || "your area"}. Exact address shared after booking.`}</Text>
            {!ws.is_published ? <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.sm }}>Your business isn&apos;t published yet, so it won&apos;t appear on the map.</Text> : null}
          </>
        ) : <Text style={{ fontSize: 13, color: c.stone, lineHeight: 19 }}>{d?.location_visibility === "after_booking" ? "Customers don't see a pin. They receive your address after booking." : "Nothing is public yet. Save a location and choose a visibility option to preview it here."}</Text>}
      </Card>
    </Page>
  );
}
