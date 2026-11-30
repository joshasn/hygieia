import * as Location from "expo-location";

export type LatLng = { lat: number; lng: number };
export type Place = LatLng & { label: string };

/** Philippine city/area centres for manual location selection (geographic constants, not business data). */
export const PH_AREAS: Place[] = [
  { label: "Manila", lat: 14.5995, lng: 120.9842 }, { label: "Quezon City", lat: 14.676, lng: 121.0437 }, { label: "Makati", lat: 14.5547, lng: 121.0244 },
  { label: "Taguig (BGC)", lat: 14.5176, lng: 121.0509 }, { label: "Pasig", lat: 14.5764, lng: 121.0851 }, { label: "Cebu City", lat: 10.3157, lng: 123.8854 },
  { label: "Davao City", lat: 7.1907, lng: 125.4553 }, { label: "Iloilo City", lat: 10.7202, lng: 122.5621 }, { label: "Baguio", lat: 16.4023, lng: 120.596 },
  { label: "Cagayan de Oro", lat: 8.4542, lng: 124.6319 }, { label: "Angeles", lat: 15.145, lng: 120.5887 }, { label: "Bacolod", lat: 10.6407, lng: 122.9689 },
];
export const DEFAULT_CENTER: LatLng = { lat: 14.5995, lng: 120.9842 };   // Metro Manila, only where the map opens before any location is known

/** Asks for permission only when called (when the customer taps "Near me" / the locate button). */
export async function getCurrentPosition(): Promise<{ ok: true; pos: LatLng } | { ok: false; reason: "denied" | "unavailable" }> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return { ok: false, reason: "denied" };
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { ok: true, pos: { lat: p.coords.latitude, lng: p.coords.longitude } };
  } catch { return { ok: false, reason: "unavailable" }; }
}

/** Free-text place/address search using the phone's own geocoder (no API key in the app). */
export async function searchPlace(query: string): Promise<Place[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const hits = await Location.geocodeAsync(/philippines/i.test(q) ? q : `${q}, Philippines`);
    return hits.filter((h) => h.latitude >= 4 && h.latitude <= 22 && h.longitude >= 116 && h.longitude <= 128).slice(0, 5).map((h, i) => ({ lat: h.latitude, lng: h.longitude, label: i === 0 ? q : `${q} (${i + 1})` }));
  } catch { return []; }
}

export type AddressParts = { formatted: string; street: string; barangay: string; city: string; province: string; region: string };
export async function reverseAddress(p: LatLng): Promise<AddressParts | null> {
  try {
    const [r] = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng });
    if (!r) return null;
    const street = [r.streetNumber, r.street].filter(Boolean).join(" ") || r.name || "";
    const city = r.city || r.subregion || "";
    return { formatted: r.formattedAddress || [street, r.district, city, r.region].filter(Boolean).join(", "), street, barangay: r.district || "", city, province: r.subregion && r.subregion !== city ? r.subregion : "", region: r.region || "" };
  } catch { return null; }
}

export const distanceLabel = (km: number | null | undefined) => (km == null ? null : km < 1 ? `${Math.max(50, Math.round(km * 10) * 100)} m away` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`);
