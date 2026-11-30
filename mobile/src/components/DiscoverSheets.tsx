import { LocateFixed, MapPin, Search, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RADII, PRICE_BANDS, DEFAULT_FILTERS, type Avail, type Filters, type PriceBand } from "../lib/discovery";
import { PH_AREAS, getCurrentPosition, searchPlace, type Place } from "../lib/location";
import { c } from "../theme";

const Chip = ({ label, active, onPress, disabled }: { label: string; active: boolean; onPress: () => void; disabled?: boolean }) => (
  <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: active, disabled }}
    style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : "transparent", marginRight: 8, marginBottom: 8, borderRadius: 6, opacity: disabled ? 0.45 : 1 }}>
    <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
  </Pressable>);
const Label = ({ children }: { children: string }) => <Text style={{ fontSize: 11, letterSpacing: 1.6, color: c.stone, marginTop: 18, marginBottom: 8 }}>{children.toUpperCase()}</Text>;

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <SafeAreaView edges={["bottom"]} style={{ backgroundColor: c.ivory, borderTopLeftRadius: 14, borderTopRightRadius: 14, maxHeight: "85%" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 18, paddingBottom: 6 }}>
            <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>{title}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><X size={20} color={c.ink} strokeWidth={1.75} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 0 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </SafeAreaView>
      </View>
    </Modal>);
}

/** Price, rating, open now, availability and distance. The same filters drive List View and Map View. */
export function FilterSheet({ f, onChange, onClose, signedIn }: { f: Filters; onChange: (f: Filters) => void; onClose: () => void; signedIn: boolean }) {
  const set = (p: Partial<Filters>) => onChange({ ...f, ...p });
  return (
    <Sheet title="Filters" onClose={onClose}>
      <Label>Distance</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        <Chip label="Any" active={!f.radiusKm} onPress={() => set({ radiusKm: null })} />
        {RADII.map((r) => <Chip key={r} label={`${r} km`} active={f.radiusKm === r} disabled={!f.center} onPress={() => set({ radiusKm: r })} />)}
      </View>
      {!f.center && <Text style={{ fontSize: 12, color: c.stone }}>Set your location (Near me, or choose an area) to filter by distance.</Text>}
      <Label>Price (starting service)</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{(Object.keys(PRICE_BANDS) as PriceBand[]).map((k) => <Chip key={k} label={PRICE_BANDS[k].label} active={f.price === k} onPress={() => set({ price: k })} />)}</View>
      <Label>Rating</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{[0, 3, 4, 4.5].map((r) => <Chip key={r} label={r === 0 ? "Any" : `${r}+ stars`} active={f.minRating === r} onPress={() => set({ minRating: r })} />)}</View>
      <Label>Availability</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {([["any", "Any"], ["today", "Available today"], ["week", "Available this week"]] as [Avail, string][]).map(([k, l]) => <Chip key={k} label={l} active={f.avail === k} disabled={k !== "any" && !signedIn} onPress={() => set({ avail: k })} />)}
      </View>
      {!signedIn && <Text style={{ fontSize: 12, color: c.stone }}>Sign in to filter by real-time availability.</Text>}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18, minHeight: 44 }}>
        <Text style={{ fontSize: 15, color: c.ink }}>Open now</Text><Switch value={f.openNow} onValueChange={(v) => set({ openNow: v })} accessibilityLabel="Open now" />
      </View>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
        <Pressable onPress={() => onChange({ ...DEFAULT_FILTERS, q: f.q, center: f.center, sort: f.sort })} accessibilityRole="button" style={{ flex: 1, minHeight: 48, borderWidth: 1, borderColor: c.ink, alignItems: "center", justifyContent: "center", borderRadius: 6 }}><Text style={{ color: c.ink }}>Reset</Text></Pressable>
        <Pressable onPress={onClose} accessibilityRole="button" style={{ flex: 1, minHeight: 48, backgroundColor: c.ink, alignItems: "center", justifyContent: "center", borderRadius: 6 }}><Text style={{ color: c.ivory, fontWeight: "600" }}>Show results</Text></Pressable>
      </View>
    </Sheet>);
}

/** Choose where to look: current location (asks permission now), a typed place, or a city. Works without location permission. */
export function LocationSheet({ onPick, onClose, onClear, hasCenter }: { onPick: (p: Place, source: "gps" | "manual") => void; onClose: () => void; onClear: () => void; hasCenter: boolean }) {
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [results, setResults] = useState<Place[]>(); const [note, setNote] = useState<string>();
  async function locate() {
    setBusy(true); setNote(undefined);
    const r = await getCurrentPosition();
    setBusy(false);
    if (r.ok) { onPick({ ...r.pos, label: "Near me" }, "gps"); onClose(); }
    else setNote(r.reason === "denied" ? "Location permission is off. You can still search for a place or pick a city below." : "We couldn't get your location. Search for a place or pick a city instead.");
  }
  async function search() { setBusy(true); setNote(undefined); const r = await searchPlace(q); setBusy(false); setResults(r); if (r.length === 0) setNote("No places found. Try a nearby city or landmark."); }
  return (
    <Sheet title="Where are you looking?" onClose={onClose}>
      <Pressable onPress={locate} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, padding: 12, borderWidth: 1, borderColor: c.ink, borderRadius: 8 }}>
        <LocateFixed size={20} color={c.ink} strokeWidth={1.75} /><View style={{ flex: 1 }}><Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>Use my current location</Text><Text style={{ fontSize: 12, color: c.stone }}>Find businesses near you</Text></View>
        {busy ? <ActivityIndicator /> : null}
      </Pressable>
      {note ? <Text style={{ fontSize: 13, color: c.stone, marginTop: 10, lineHeight: 19 }}>{note}</Text> : null}
      <Label>Search a place</Label>
      <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 6, paddingHorizontal: 12, minHeight: 48, gap: 8 }}>
        <Search size={16} color={c.stone} strokeWidth={1.75} />
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={search} returnKeyType="search" placeholder="City, neighbourhood or landmark" placeholderTextColor="#9a928a" style={{ flex: 1, fontSize: 15, color: c.ink }} />
      </View>
      {(results ?? []).map((p) => (
        <Pressable key={p.label + p.lat} onPress={() => { onPick(p, "manual"); onClose(); }} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderBottomWidth: 1, borderColor: c.line }}>
          <MapPin size={16} color={c.stone} strokeWidth={1.75} /><Text style={{ color: c.ink }}>{p.label}</Text></Pressable>))}
      <Label>Popular areas</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{PH_AREAS.map((a) => <Chip key={a.label} label={a.label} active={false} onPress={() => { onPick(a, "manual"); onClose(); }} />)}</View>
      {hasCenter ? <Pressable onPress={() => { onClear(); onClose(); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center", marginTop: 6 }}><Text style={{ color: c.ink, textDecorationLine: "underline" }}>Clear location</Text></Pressable> : null}
    </Sheet>);
}
