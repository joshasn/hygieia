"use client";

import "leaflet/dist/leaflet.css";
import type { Map as LMap, Marker } from "leaflet";
import { useEffect, useRef, useState, useTransition } from "react";
import { reverseGeocode, saveLocation, searchPlaces, type Address, type Place } from "../../manage";

type Vis = "exact" | "approximate" | "after_booking" | "hidden";
const OPTIONS: { value: Vis; title: string; body: string }[] = [
  { value: "exact", title: "Exact location visible", body: "Customers see your pin and street address on the map and your profile." },
  { value: "approximate", title: "Approximate location visible", body: "Customers see a pin within about 300 to 600 metres. The exact address is shared after booking." },
  { value: "after_booking", title: "Address shared after booking", body: "No pin on the map. Customers get the address once they have booked." },
];
const MANILA: [number, number] = [14.5995, 120.9842];
const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
export type Initial = { lat: number | null; lng: number | null; address: Address; visibility: Vis; homeBased: boolean; pinLat: number | null; pinLng: number | null };

export function LocationEditor({ businessId, name, isOwner, published, initial }: { businessId: string; name: string; isOwner: boolean; published: boolean; initial: Initial }) {
  const el = useRef<HTMLDivElement>(null), map = useRef<LMap | null>(null), marker = useRef<Marker | null>(null), lib = useRef<typeof import("leaflet") | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(initial.lat != null && initial.lng != null ? { lat: initial.lat, lng: initial.lng } : null);
  const [addr, setAddr] = useState<Address>(initial.address), [vis, setVis] = useState<Vis>(initial.visibility), [home, setHome] = useState(initial.homeBased);
  const [term, setTerm] = useState(""), [hits, setHits] = useState<Place[]>([]), [pending, start] = useTransition(), [msg, setMsg] = useState<{ ok?: string; error?: string }>(), [dirty, setDirty] = useState(false);
  const placeRef = useRef<(p: { lat: number; lng: number }, fill?: boolean) => void>(() => {});

  const place = (p: { lat: number; lng: number }, fill = true) => {
    setPin(p); setDirty(true);
    const L = lib.current, m = map.current;
    if (L && m) { if (marker.current) marker.current.setLatLng([p.lat, p.lng]); else { marker.current = L.marker([p.lat, p.lng], { draggable: true, icon: pinIcon(L) }).addTo(m); marker.current.on("dragend", () => { const ll = marker.current!.getLatLng(); placeRef.current({ lat: ll.lat, lng: ll.lng }); }); } m.setView([p.lat, p.lng], Math.max(m.getZoom(), 16)); }
    if (fill) start(async () => { const a = await reverseGeocode(p.lat, p.lng); if (a) setAddr((c) => ({ formatted: a.formatted || c.formatted, street: a.street || c.street, barangay: a.barangay || c.barangay, city: a.city || c.city, province: a.province || c.province, region: a.region || c.region })); });
  };
  useEffect(() => { placeRef.current = place; });

  useEffect(() => {
    let dead = false;
    (async () => {
      const L = (await import("leaflet")).default ?? (await import("leaflet"));
      if (dead || !el.current || map.current) return;
      lib.current = L as typeof import("leaflet");
      const m = L.map(el.current, { zoomControl: true }).setView(pin ? [pin.lat, pin.lng] : MANILA, pin ? 16 : 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(m);
      map.current = m;
      m.on("click", (e) => placeRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
      if (pin) { marker.current = L.marker([pin.lat, pin.lng], { draggable: true, icon: pinIcon(L as typeof import("leaflet")) }).addTo(m); marker.current.on("dragend", () => { const ll = marker.current!.getLatLng(); placeRef.current({ lat: ll.lat, lng: ll.lng }); }); }
    })();
    return () => { dead = true; map.current?.remove(); map.current = null; marker.current = null; };
    // the map is created once; pin updates go through place()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setA = (k: keyof Address, v: string) => { setAddr({ ...addr, [k]: v }); setDirty(true); };
  const find = () => start(async () => {
    setMsg(undefined);
    const q = term || addr.formatted || [addr.street, addr.barangay, addr.city].filter(Boolean).join(", ");
    const r = await searchPlaces(q);
    if (r.error) return setMsg({ error: r.error });
    if (!r.places.length) return setMsg({ error: "We couldn't find that address. Try adding the city, or click the map to place the pin yourself." });
    setHits(r.places); place(r.places[0], true);
  });
  const choose = (v: Vis) => {
    if (v === "exact" && home && !window.confirm("This is a home-based business. Showing the exact location makes your street address public. Show it anyway?")) { setVis("approximate"); setDirty(true); return; }
    setVis(v); setDirty(true);
  };
  const save = () => start(async () => {
    setMsg(undefined);
    if ((vis === "exact" || vis === "approximate") && !pin) return setMsg({ error: "Place a map pin first." });
    const r = await saveLocation(businessId, { lat: pin?.lat ?? null, lng: pin?.lng ?? null, address: addr, visibility: vis, homeBased: isOwner ? home : null });
    if (r.error) setMsg({ error: r.error }); else { setMsg({ ok: "Location saved." }); setDirty(false); }
  });
  const vv = initial.visibility;

  return (
    <div className="mt-6 space-y-6">
      <section className="border border-line bg-paper p-5">
        <h2 className="text-sm font-semibold">Address</h2>
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); find(); }}>
          <input className={`${field} flex-1`} placeholder="Search for an address: street, barangay, city" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search for an address" />
          <button className="h-10 bg-ink px-4 text-sm text-ivory disabled:opacity-60" disabled={pending}>{pending ? "Searching…" : "Find on map"}</button>
        </form>
        {hits.length > 1 && <ul className="mt-2 border border-line text-sm">{hits.slice(1).map((h, i) => <li key={i}><button className="w-full px-3 py-2 text-left hover:bg-ivory" onClick={() => place(h, true)}>{h.label}</button></li>)}</ul>}
        <div ref={el} className="mt-4 h-80 w-full border border-line" role="application" aria-label="Map: click to place your pin, drag the pin to adjust it" />
        <p className="mt-2 text-xs text-stone">{pin ? "Drag the pin or click the map to adjust it." : "Search above or click the map to place your pin."}{pin ? ` Pin: ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : ""}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {([["street", "Street address"], ["barangay", "Barangay"], ["city", "City / municipality"], ["province", "Province"]] as [keyof Address, string][]).map(([k, l]) => (
            <label key={k} className="block"><span className="eyebrow mb-1 block">{l}</span><input className={field} value={addr[k]} onChange={(e) => setA(k, e.target.value)} /></label>))}
        </div>
      </section>

      <section className="border border-line bg-paper p-5">
        <h2 className="text-sm font-semibold">Privacy</h2>
        <label className="mt-3 flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={home} disabled={!isOwner} onChange={(e) => { setHome(e.target.checked); setDirty(true); if (e.target.checked && vis === "exact") setVis("approximate"); }} />
          <span><span className="font-medium">Home-based business</span><span className="block text-xs text-stone">{isOwner ? "Your home address is never shown publicly unless you choose it." : "Only the owner can change this."}</span></span></label>
        <div role="radiogroup" aria-label="Location visibility" className="mt-4 space-y-2">
          {OPTIONS.map((o) => (
            <label key={o.value} className={`flex cursor-pointer items-start gap-3 border p-3 text-sm ${vis === o.value ? "border-ink" : "border-line"}`}>
              <input type="radio" name="vis" className="mt-1" checked={vis === o.value} onChange={() => choose(o.value)} />
              <span><span className="font-medium">{o.title}</span><span className="block text-xs text-stone">{o.body}</span></span></label>))}
        </div>
        {vis === "hidden" && <p className="mt-2 text-xs text-stone">Not set yet. Your business doesn&apos;t appear on the map until you pick an option above.</p>}
        {msg?.error && <p role="alert" className="mt-3 text-sm text-danger">{msg.error}</p>}{msg?.ok && <p className="mt-3 text-sm text-sage">{msg.ok}</p>}
        <button className="mt-4 h-10 bg-ink px-5 text-sm text-ivory disabled:opacity-60" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save location"}</button>
      </section>

      <section className="border border-line bg-paper p-5">
        <h2 className="text-sm font-semibold">What customers see</h2>
        {initial.pinLat != null ? (
          <p className="mt-2 text-sm"><span className="font-medium">{name}</span><span className="block text-stone">{vv === "exact" ? (initial.address.formatted || [initial.address.street, initial.address.barangay, initial.address.city].filter(Boolean).join(", ")) : `Approximate area: ${[initial.address.barangay, initial.address.city].filter(Boolean).join(", ") || "your area"}`}</span></p>
        ) : <p className="mt-2 text-sm text-stone">{vv === "after_booking" ? "Customers don't see a pin. They receive your address after booking." : "Nothing is public yet. Save a location and choose a visibility option."}</p>}
        {!published && <p className="mt-2 text-xs text-stone">Your business isn&apos;t published yet, so it won&apos;t appear on the map.</p>}
      </section>
    </div>
  );
}
function pinIcon(L: typeof import("leaflet")) {
  return L.divIcon({ className: "", html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#1b1816;border:2px solid #fff;transform:rotate(-45deg);box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>', iconSize: [22, 22], iconAnchor: [11, 22] });
}
