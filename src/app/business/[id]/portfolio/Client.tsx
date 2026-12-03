"use client";

import { useRef, useState, useTransition } from "react";
import { deleteMyPost, saveMyPost, submitPost, uploadMyPhoto, withdrawPost } from "../../inspiration";
import type { Platform } from "../inspiration/Client";

const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
const STATUS: Record<string, string> = { draft: "Draft", pending_review: "Awaiting approval", changes_requested: "Changes requested", published: "Published", rejected: "Not approved", archived: "Archived" };
export type MyPost = { id: string; image_url: string; title: string | null; description: string | null; tags: string[]; status: string; platform_category_id: string | null; linked_service_id: string | null; rights_confirmed_at: string | null; saves: number; review: { action: string; note: string | null } | null };
const Err = ({ e }: { e?: string }) => (e ? <p role="alert" className="text-sm text-danger">{e}</p> : null);

export function UploadMine({ businessId }: { businessId: string }) {
  const [p, start] = useTransition(), [e, setE] = useState<string>(), ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} className="flex flex-wrap items-center gap-2 border border-line bg-paper p-4" onSubmit={(ev) => { ev.preventDefault(); const fd = new FormData(ev.currentTarget);
      start(async () => { const r = await uploadMyPhoto(businessId, fd); setE(r.error); if (!r.error) ref.current?.reset(); }); }}>
      <input type="file" name="file" accept="image/jpeg,image/png,image/webp" className="text-sm" required />
      <button className={`${btn} bg-ink text-ivory`} disabled={p}>{p ? "Uploading…" : "Add photo"}</button>
      <p className="w-full text-xs text-stone">JPG, PNG or WebP, up to 5 MB. New photos start as private drafts.</p>
      <Err e={e} />
    </form>);
}

function Editor({ businessId, post, platform, services, onDone }: { businessId: string; post: MyPost; platform: Platform[]; services: { id: string; name: string }[]; onDone: () => void }) {
  const [v, setV] = useState({ title: post.title ?? "", description: post.description ?? "", categoryId: post.platform_category_id ?? "", serviceId: post.linked_service_id ?? "", tags: post.tags.join(", "), rights: false });
  const [p, start] = useTransition(), [e, setE] = useState<string>();
  return (
    <form className="col-span-full mt-3 space-y-3 border border-line bg-ivory p-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await saveMyPost(businessId, post.id, v); setE(r.error); if (!r.error) onDone(); }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Title" value={v.title} onChange={(x) => setV({ ...v, title: x.target.value })} maxLength={100} />
        <select className={field} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x.target.value })}><option value="">Category (required)</option>
          {platform.filter((c) => !c.parent_id).map((t) => <optgroup key={t.id} label={t.name}>{platform.filter((c) => c.parent_id === t.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}</select>
        <textarea className="min-h-16 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink sm:col-span-2" placeholder="Describe the work" value={v.description} onChange={(x) => setV({ ...v, description: x.target.value })} maxLength={600} />
        <select className={field} value={v.serviceId} onChange={(x) => setV({ ...v, serviceId: x.target.value })}><option value="">Service this is an example of</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <input className={field} placeholder="Tags, comma separated" value={v.tags} onChange={(x) => setV({ ...v, tags: x.target.value })} />
      </div>
      {post.rights_confirmed_at ? <p className="text-xs text-sage">Rights and consent confirmed.</p> : (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={v.rights} onChange={(x) => setV({ ...v, rights: x.target.checked })} />
          <span>I confirm this is my own work, that I may share it, and that any identifiable client has given consent.</span></label>)}
      <Err e={e} /><button className={`${btn} bg-ink text-ivory`} disabled={p}>{p ? "Saving…" : "Save"}</button>
    </form>);
}

export function MyPosts({ businessId, posts, platform, services }: { businessId: string; posts: MyPost[]; platform: Platform[]; services: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState<string | null>(null), [p, start] = useTransition(), [err, setErr] = useState<Record<string, string | undefined>>({});
  const run = (id: string, f: () => Promise<{ error?: string }>) => start(async () => { const r = await f(); setErr((s) => ({ ...s, [id]: r.error })); });
  if (!posts.length) return <p className="mt-3 border border-line bg-paper p-6 text-sm text-stone">No work yet. Add a photo above.</p>;
  return (
    <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((m) => {
        const editable = m.status === "draft" || m.status === "changes_requested";
        return (
          <li key={m.id} className="border border-line bg-paper">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.image_url} alt={m.title ?? "Portfolio photo"} className="aspect-square w-full object-cover" />
            <div className="space-y-2 p-3 text-sm">
              <p className="truncate font-medium">{m.title ?? "Untitled"}</p>
              <p className={m.status === "published" ? "text-sage" : m.status === "rejected" ? "text-danger" : "text-stone"}>{STATUS[m.status] ?? m.status}{m.status === "published" ? ` · ${m.saves} saves` : ""}</p>
              {m.review?.note && (m.status === "changes_requested" || m.status === "rejected") && <p className="border-l-2 border-clay bg-sand/50 p-2 text-xs">Reviewer: {m.review.note}</p>}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {editable && <button className="underline" onClick={() => setEditing(editing === m.id ? null : m.id)}>Edit details</button>}
                {editable && <button className="underline" disabled={p} onClick={() => run(m.id, () => submitPost(businessId, m.id, ""))}>Submit for approval</button>}
                {m.status === "pending_review" && <button className="underline" disabled={p} onClick={() => run(m.id, () => withdrawPost(businessId, m.id))}>Withdraw</button>}
                {editable && <button className="text-danger underline" disabled={p} onClick={() => window.confirm("Delete this photo?") && run(m.id, () => deleteMyPost(businessId, m.id))}>Delete</button>}
              </div>
              <Err e={err[m.id]} />
              {editing === m.id && <Editor businessId={businessId} post={m} platform={platform} services={services} onDone={() => setEditing(null)} />}
            </div>
          </li>);
      })}
    </ul>);
}
