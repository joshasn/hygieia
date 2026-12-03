import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { Categories, ReviewQueue, Stats, type Activity, type Pending, StyleCard, StyleForm, type Artist, type Media, type Platform, type Style } from "./Client";

export default async function Inspiration({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, can } = await requireWorkspace(id);
  if (!can("manage_portfolio")) redirect(`/business/${id}`);
  const [cats, styles, media, links, svc, plat, staff, stats, top, pend, hist] = await Promise.all([
    supabase.from("inspiration_categories").select("id, name").eq("business_id", id).order("sort_order"),
    supabase.from("inspiration_styles").select("id, name, description, category_id, tags, is_published").eq("business_id", id).order("created_at"),
    supabase.from("inspiration_media").select("id, style_id, image_url, caption, tags, is_published, status, title, description, platform_category_id, linked_service_id, staff_user_id, rights_confirmed_at").eq("business_id", id).order("created_at"),
    supabase.from("inspiration_style_services").select("style_id, service_id"),
    supabase.from("services").select("id, name").eq("business_id", id).eq("is_active", true).order("name"),
    supabase.from("inspiration_categories").select("id, name, parent_id").is("business_id", null).eq("is_active", true).order("sort_order"),
    supabase.from("staff_members").select("user_id, display_name").eq("business_id", id).eq("is_active", true).not("user_id", "is", null).order("display_name"),
    supabase.rpc("portfolio_stats", { p_business: id }),
    supabase.rpc("portfolio_top_saved", { p_business: id, p_limit: 5 }),
    supabase.from("inspiration_media").select("id, image_url, title, description, staff_user_id, platform_category_id, linked_service_id").eq("business_id", id).eq("status", "pending_review").order("updated_at"),
    supabase.from("inspiration_reviews").select("id, post_id, post_title, actor_user_id, action, note, created_at").eq("business_id", id).order("created_at", { ascending: false }).limit(12),
  ]);
  const names = new Map(((staff.data ?? []) as { user_id: string; display_name: string }[]).map((s) => [s.user_id, s.display_name]));
  const platName = new Map(((plat.data ?? []) as Platform[]).map((c) => [c.id, c.name]));
  const svcName = new Map(((svc.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const resub = new Set(((hist.data ?? []) as { post_id: string | null; action: string }[]).filter((h) => h.action === "changes_requested").map((h) => h.post_id));
  const pending: Pending[] = ((pend.data ?? []) as { id: string; image_url: string; title: string | null; description: string | null; staff_user_id: string | null; platform_category_id: string | null; linked_service_id: string | null }[]).map((m) => ({
    id: m.id, image_url: m.image_url, title: m.title, description: m.description, artist: m.staff_user_id ? names.get(m.staff_user_id) ?? null : null,
    category: m.platform_category_id ? platName.get(m.platform_category_id) ?? null : null, service: m.linked_service_id ? svcName.get(m.linked_service_id) ?? null : null, resubmitted: resub.has(m.id) }));
  const activity: Activity[] = ((hist.data ?? []) as { id: string; post_title: string | null; actor_user_id: string | null; action: string; note: string | null; created_at: string }[]).map((h) => ({
    id: h.id, title: h.post_title, action: h.action, note: h.note, actor: h.actor_user_id ? names.get(h.actor_user_id) ?? "Owner or approver" : "System", at: h.created_at }));
  const platform = (plat.data ?? []) as Platform[];
  const artists = ((staff.data ?? []) as { user_id: string; display_name: string }[]).map((s) => ({ user_id: s.user_id, name: s.display_name })) as Artist[];
  const st = ((stats.data ?? [])[0] ?? { published: 0, drafts: 0, pending: 0, archived: 0, saves: 0, saving_customers: 0 }) as Record<string, number>;
  const counts = { published: Number(st.published), drafts: Number(st.drafts), pending: Number(st.pending), archived: Number(st.archived), saves: Number(st.saves), saving_customers: Number(st.saving_customers) };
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
      <h2 className="mt-8 font-medium">Awaiting approval ({pending.length})</h2><div className="mt-3"><ReviewQueue businessId={id} pending={pending} activity={activity} /></div>
      <h2 className="mt-8 font-medium">Portfolio at a glance</h2><div className="mt-3"><Stats s={counts} top={(top.data ?? []) as { post_id: string; title: string | null; image_url: string; saves: number }[]} /></div>
      <h2 className="mt-8 font-medium">Categories</h2><div className="mt-3"><Categories businessId={id} cats={categories} /></div>
      <h2 className="mt-8 font-medium">Add a style</h2><div className="mt-3"><StyleForm businessId={id} cats={categories} services={services} /></div>
      <h2 className="mt-8 font-medium">Your styles ({list.length})</h2>
      <ul className="mt-3 space-y-4">{list.length === 0 && <li className="border border-line bg-paper p-6 text-sm text-stone">No styles yet.</li>}
        {list.map((s) => <StyleCard key={s.id} businessId={id} style={s} cats={categories} services={services} platform={platform} artists={artists} />)}</ul>
    </div>
  );
}
