import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/business";
import { MyPosts, UploadMine, type MyPost } from "./Client";
import type { Platform } from "../inspiration/Client";

/** A team member's own portfolio work: draft, submit for approval, see the decision and (for approved work) saves. */
export default async function MyPortfolio({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ws, can } = await requireWorkspace(id);
  if (can("manage_portfolio")) redirect(`/business/${id}/inspiration`);
  const uid = (await supabase.auth.getUser()).data.user?.id;
  const [posts, plat, svc, saves, notes] = await Promise.all([
    supabase.from("inspiration_media").select("id, image_url, title, description, tags, status, platform_category_id, linked_service_id, rights_confirmed_at").eq("business_id", id).eq("staff_user_id", uid ?? "").order("created_at", { ascending: false }),
    supabase.from("inspiration_categories").select("id, name, parent_id").is("business_id", null).eq("is_active", true).order("sort_order"),
    supabase.from("services").select("id, name").eq("business_id", id).eq("is_active", true).order("name"),
    supabase.rpc("my_post_saves", { p_business: id }),
    supabase.from("inspiration_reviews").select("post_id, action, note, created_at").eq("business_id", id).in("action", ["changes_requested", "rejected", "approved"]).order("created_at", { ascending: false }),
  ]);
  const saveBy = new Map(((saves.data ?? []) as { post_id: string; saves: number }[]).map((s) => [s.post_id, Number(s.saves)]));
  const lastNote = new Map<string, { action: string; note: string | null }>();
  for (const n of (notes.data ?? []) as { post_id: string; action: string; note: string | null }[]) if (!lastNote.has(n.post_id)) lastNote.set(n.post_id, n);
  const list: MyPost[] = ((posts.data ?? []) as Omit<MyPost, "saves" | "review">[]).map((p) => ({ ...p, saves: saveBy.get(p.id) ?? 0, review: lastNote.get(p.id) ?? null }));
  return (
    <div>
      <p className="eyebrow">{ws.name}</p>
      <h1 className="display text-3xl mt-2">My portfolio</h1>
      <p className="mt-1 text-sm text-stone">Add photos of your finished work. Nothing is shown to customers until the business owner or an approver publishes it.</p>
      <div className="mt-6"><UploadMine businessId={id} /></div>
      <h2 className="mt-8 font-medium">Your work ({list.length})</h2>
      <MyPosts businessId={id} posts={list} platform={(plat.data ?? []) as Platform[]} services={(svc.data ?? []) as { id: string; name: string }[]} />
    </div>
  );
}
