import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { LocationEditor, type Initial } from "./Editor";

type Loc = { latitude: number | null; longitude: number | null; formatted_address: string | null; street_address: string | null; barangay: string | null; city_municipality: string | null; province: string | null; region: string | null;
  location_visibility: Initial["visibility"]; is_home_based: boolean; pin_lat: number | null; pin_lng: number | null };

export default async function Location({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, can } = await requireWorkspace(id);
  if (!can("manage_business_settings")) redirect(`/business/${id}`);
  // Exact address data is only readable through this member-only function; the public API can't read it.
  const { data } = await supabase.rpc("get_business_location", { p_business: id });
  const d = ((data ?? []) as Loc[])[0];
  const initial: Initial = { lat: d?.latitude ?? null, lng: d?.longitude ?? null, visibility: d?.location_visibility ?? "hidden", homeBased: !!d?.is_home_based, pinLat: d?.pin_lat ?? null, pinLng: d?.pin_lng ?? null,
    address: { formatted: d?.formatted_address ?? "", street: d?.street_address ?? "", barangay: d?.barangay ?? "", city: d?.city_municipality ?? "", province: d?.province ?? "", region: d?.region ?? "" } };
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Business Location</h1>
      <p className="text-sm text-stone">Where customers find you on the map. You choose how much of your address is public.</p>
      <LocationEditor key={`${initial.lat}-${initial.lng}-${initial.visibility}`} businessId={id} name={ws.name} isOwner={ws.role === "owner"} published={ws.is_published} initial={initial} />
    </div>
  );
}
