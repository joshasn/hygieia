import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { ProfileForm } from "./Client";

export default async function Profile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, can } = await requireWorkspace(id);
  if (!can("manage_business_settings")) redirect(`/business/${id}`);
  const { data: b } = await supabase.from("businesses").select("name, tagline, description, phone, email, region, province, city_municipality, barangay, is_published").eq("id", id).maybeSingle();
  if (!b) redirect(`/business/${id}`);
  return (
    <div>
      <p className="eyebrow">Business Profile</p>
      <h1 className="display text-3xl mt-2">{ws.name}</h1>
      <p className="mt-1 text-sm text-stone">This is what customers see on your marketplace page. Map pin, photos, portfolio and booking policies are edited in the mobile app for now.</p>
      <ProfileForm businessId={id} canPublish={ws.status === "active"} initial={{ name: b.name, tagline: b.tagline ?? "", description: b.description ?? "", phone: b.phone ?? "", email: b.email ?? "", region: b.region ?? "", province: b.province ?? "", city: b.city_municipality ?? "", barangay: b.barangay ?? "", isPublished: b.is_published }} />
    </div>
  );
}
