import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { Categories, StyleCard, StyleForm, type Media, type Style } from "./Client";

export default async function Inspiration({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("manage_portfolio")) redirect(`/business/${id}`);
  const [cats, styles, media, links, svc] = await Promise.all([
    supabase.from("inspiration_categories").select("id, name").eq("business_id", id).order("sort_order"),
    supabase.from("inspiration_styles").select("id, name, description, category_id, tags, is_published").eq("business_id", id).order("created_at"),
    supabase.from("inspiration_media").select("id, style_id, image_url, caption, tags, is_published").eq("business_id", id).order("created_at"),
    supabase.from("inspiration_style_services").select("style_id, service_id"),
    supabase.from("services").select("id, name").eq("business_id", id).eq("is_active", true).order("name"),
  ]);
  const byStyle = new Map<string, Media[]>(), svcByStyle = new Map<string, string[]>();
  for (const m of (media.data ?? []) as (Media & { style_id: string | null })[]) if (m.style_id) byStyle.set(m.style_id, [...(byStyle.get(m.style_id) ?? []), m]);
  for (const l of (links.data ?? []) as { style_id: string; service_id: string }[]) svcByStyle.set(l.style_id, [...(svcByStyle.get(l.style_id) ?? []), l.service_id]);
  const list = ((styles.data ?? []) as Omit<Style, "media" | "serviceIds">[]).map((s) => ({ ...s, media: byStyle.get(s.id) ?? [], serviceIds: svcByStyle.get(s.id) ?? [] }));
  const categories = (cats.data ?? []) as { id: string; name: string }[], services = (svc.data ?? []) as { id: string; name: string }[];
  return (
    <div>
      <p className="eyebrow">Inspiration</p>
      <h1 className="display text-3xl mt-2">Styles & portfolio</h1>
      <p className="mt-1 text-sm text-stone">Show only work you genuinely offer. Customers (and any future style matching) can only see what you publish here, and a style can only be linked to your own services.</p>
      <h2 className="mt-8 font-medium">Categories</h2><div className="mt-3"><Categories businessId={id} cats={categories} /></div>
      <h2 className="mt-8 font-medium">Add a style</h2><div className="mt-3"><StyleForm businessId={id} cats={categories} services={services} /></div>
      <h2 className="mt-8 font-medium">Your styles ({list.length})</h2>
      <ul className="mt-3 space-y-4">{list.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No styles yet.</li>}
        {list.map((s) => <StyleCard key={s.id} businessId={id} style={s} cats={categories} services={services} />)}</ul>
    </div>
  );
}
