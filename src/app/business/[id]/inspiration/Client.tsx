"use client";

import { useRef, useState, useTransition } from "react";
import { addCategory, deleteCategory, deleteMedia, deleteStyle, reviewPost, savePostDetails, saveStyle, setPostStatus, setStylePublished, uploadInspirationImage } from "../../inspiration";

const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
type Cat = { id: string; name: string }; type Svc = { id: string; name: string };
export type Media = { id: string; image_url: string; caption: string | null; tags: string[]; is_published: boolean; status: string; title: string | null; description: string | null; platform_category_id: string | null; linked_service_id: string | null; staff_user_id: string | null; rights_confirmed_at: string | null };
export type Platform = { id: string; name: string; parent_id: string | null };
export type Artist = { user_id: string; name: string };
const STATUS: Record<string, string> = { draft: "Draft", pending_review: "Awaiting approval", changes_requested: "Changes requested", published: "Published", rejected: "Rejected", archived: "Archived" };
export type Style = { id: string; name: string; description: string | null; category_id: string | null; tags: string[]; is_published: boolean; serviceIds: string[]; media: Media[] };
const Err = ({ e }: { e?: string }) => (e ? <p role="alert" className="text-sm text-danger">{e}</p> : null);

export function Categories({ businessId, cats }: { businessId: string; cats: Cat[] }) {
  const [name, setName] = useState(""), [p, start] = useTransition(), [e, setE] = useState<string>();
  return (
    <div>
      <div className="flex flex-wrap gap-2">{cats.map((c) => <span key={c.id} className="inline-flex items-center gap-2 border border-line bg-paper px-3 py-1 text-sm">{c.name}
        <button aria-label={`Delete ${c.name}`} className="text-stone hover:text-danger" disabled={p} onClick={() => start(async () => setE((await deleteCategory(businessId, c.id)).error))}>×</button></span>)}</div>
      <form className="mt-3 flex max-w-sm gap-2" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await addCategory(businessId, name); setE(r.error); if (!r.error) setName(""); }); }}>
        <input className={field} placeholder="New category (e.g. Lash styles)" value={name} onChange={(x) => setName(x.target.value)} /><button className={`${btn} bg-ink text-ivory`} disabled={p}>Add</button></form>
      <Err e={e} />
    </div>);
}

export function StyleForm({ businessId, style, cats, services, onDone }: { businessId: string; style?: Style; cats: Cat[]; services: Svc[]; onDone?: () => void }) {
  const [v, setV] = useState({ name: style?.name ?? "", description: style?.description ?? "", categoryId: style?.category_id ?? "", tags: (style?.tags ?? []).join(", "), serviceIds: style?.serviceIds ?? [] });
  const [p, start] = useTransition(), [e, setE] = useState<string>();
  return (
    <form className="space-y-3 border border-line bg-paper p-5" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await saveStyle(businessId, style?.id ?? null, v); setE(r.error);
      if (!r.error) { if (!style) setV({ name: "", description: "", categoryId: "", tags: "", serviceIds: [] }); onDone?.(); } }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Style name (e.g. Wispy hybrid lashes)" value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} required />
        <select className={field} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x.target.value })}><option value="">No category</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <textarea className="min-h-16 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink sm:col-span-2" placeholder="Describe the style honestly" value={v.description} onChange={(x) => setV({ ...v, description: x.target.value })} />
        <input className={`${field} sm:col-span-2`} placeholder="Tags, comma separated (e.g. natural, wispy, volume)" value={v.tags} onChange={(x) => setV({ ...v, tags: x.target.value })} />
      </div>
      {services.length > 0 && <div><p className="eyebrow mb-1">Services that deliver this style</p><div className="flex flex-wrap gap-x-5 gap-y-1">{services.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.serviceIds.includes(s.id)} onChange={(x) => setV({ ...v, serviceIds: x.target.checked ? [...v.serviceIds, s.id] : v.serviceIds.filter((i) => i !== s.id) })} />{s.name}</label>)}</div></div>}
      <Err e={e} /><button className={`${btn} bg-ink text-ivory`} disabled={p}>{p ? "Saving…" : style ? "Save style" : "Add style"}</button>
    </form>);
}

function PostEditor({ businessId, m, platform, services, artists, onDone }: { businessId: string; m: Media; platform: Platform[]; services: Svc[]; artists: Artist[]; onDone: () => void }) {
  const [v, setV] = useState({ title: m.title ?? "", description: m.description ?? "", categoryId: m.platform_category_id ?? "", serviceId: m.linked_service_id ?? "", staffUserId: m.staff_user_id ?? "", tags: m.tags.join(", "), rights: false });
  const [p, start] = useTransition(), [e, setE] = useState<string>();
  const tops = platform.filter((c) => !c.parent_id);
  return (
    <form className="col-span-full space-y-3 border border-line bg-ivory p-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await savePostDetails(businessId, m.id, v); setE(r.error); if (!r.error) onDone(); }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <input className={field} placeholder="Title (shown to customers)" value={v.title} onChange={(x) => setV({ ...v, title: x.target.value })} maxLength={100} />
        <select className={field} value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x.target.value })}><option value="">Category (required to publish)</option>
          {tops.map((t) => <optgroup key={t.id} label={t.name}>{platform.filter((c) => c.parent_id === t.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}</select>
        <textarea className="min-h-16 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink sm:col-span-2" placeholder="Describe this work honestly" value={v.description} onChange={(x) => setV({ ...v, description: x.target.value })} maxLength={600} />
        <select className={field} value={v.serviceId} onChange={(x) => setV({ ...v, serviceId: x.target.value })}><option value="">No linked service</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className={field} value={v.staffUserId} onChange={(x) => setV({ ...v, staffUserId: x.target.value })}><option value="">Artist (optional)</option>{artists.map((a) => <option key={a.user_id} value={a.user_id}>{a.name}</option>)}</select>
        <input className={`${field} sm:col-span-2`} placeholder="Tags, comma separated" value={v.tags} onChange={(x) => setV({ ...v, tags: x.target.value })} />
      </div>
      <p className="text-xs text-stone">The price and duration customers see come from the linked service. They are never typed here.</p>
      {m.rights_confirmed_at ? <p className="text-xs text-sage">Rights and consent confirmed on {new Date(m.rights_confirmed_at).toLocaleDateString("en-PH")}.</p> : (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={v.rights} onChange={(x) => setV({ ...v, rights: x.target.checked })} />
          <span>I confirm this is my business&apos;s own work, that I have the right to publish this photo, and that any identifiable client has given consent.</span></label>)}
      <Err e={e} /><button className={`${btn} bg-ink text-ivory`} disabled={p}>{p ? "Saving…" : "Save details"}</button>
    </form>);
}

export function StyleCard({ businessId, style, cats, services, platform, artists }: { businessId: string; style: Style; cats: Cat[]; services: Svc[]; platform: Platform[]; artists: Artist[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState(false), [p, start] = useTransition(), [e, setE] = useState<string>(), file = useRef<HTMLInputElement>(null);
  const cat = cats.find((c) => c.id === style.category_id)?.name;
  const run = (f: () => Promise<{ error?: string }>) => start(async () => setE((await f()).error));
  return (
    <li className="border border-line bg-paper p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="font-medium">{style.name} <span className={`ml-2 text-xs uppercase tracking-wider ${style.is_published ? "text-sage" : "text-stone"}`}>{style.is_published ? "Published" : "Draft"}</span></p>
          <p className="text-sm text-stone">{[cat, style.serviceIds.length ? `${style.serviceIds.length} linked service(s)` : null, style.tags.length ? style.tags.join(" · ") : null].filter(Boolean).join(" · ") || "No details yet"}</p>
          {style.description && <p className="mt-1 text-sm">{style.description}</p>}</div>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit"}</button>
          <button className={btn} disabled={p} onClick={() => run(() => setStylePublished(businessId, style.id, !style.is_published))}>{style.is_published ? "Unpublish" : "Publish"}</button>
          <button className={`${btn} text-danger`} disabled={p} onClick={() => window.confirm(`Delete "${style.name}" and its ${style.media.length} image(s)?`) && run(() => deleteStyle(businessId, style.id))}>Delete</button>
        </div>
      </div>
      {edit && <div className="mt-4"><StyleForm businessId={businessId} style={style} cats={cats} services={services} onDone={() => setEdit(false)} /></div>}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {style.media.map((m) => (
          <figure key={m.id} className="border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.image_url} alt={m.title ?? m.caption ?? style.name} className={`aspect-square w-full object-cover ${m.status === "published" ? "" : "opacity-60"}`} />
            <figcaption className="space-y-1 p-2 text-xs"><p className="truncate">{m.title ?? m.caption ?? "Untitled"}</p>
              <p className={m.status === "published" ? "text-sage" : "text-stone"}>{STATUS[m.status] ?? m.status}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1"><button className="underline" onClick={() => setEditing(editing === m.id ? null : m.id)}>Details</button>
                {m.status === "published" ? <button className="underline" disabled={p} onClick={() => run(() => setPostStatus(businessId, m.id, "draft"))}>Unpublish</button>
                  : m.status !== "archived" && <button className="underline" disabled={p} onClick={() => run(() => setPostStatus(businessId, m.id, "published"))}>Publish</button>}
                {m.status !== "archived" ? <button className="underline" disabled={p} onClick={() => run(() => setPostStatus(businessId, m.id, "archived"))}>Archive</button>
                  : <button className="underline" disabled={p} onClick={() => run(() => setPostStatus(businessId, m.id, "draft"))}>Restore</button>}
                <button className="text-danger underline" disabled={p} onClick={() => window.confirm("Delete this image permanently?") && run(() => deleteMedia(businessId, m.id))}>Delete</button></div></figcaption>
          </figure>))}
        {editing && style.media.filter((m) => m.id === editing).map((m) => <PostEditor key={m.id} businessId={businessId} m={m} platform={platform} services={services} artists={artists} onDone={() => setEditing(null)} />)}
      </div>
      <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); const fd = new FormData(ev.currentTarget); fd.set("styleId", style.id);
        start(async () => { const r = await uploadInspirationImage(businessId, fd); setE(r.error); if (!r.error) { ev.currentTarget?.reset(); if (file.current) file.current.value = ""; } }); }}>
        <input ref={file} type="file" name="file" accept="image/jpeg,image/png,image/webp" className="text-sm" required />
        <input name="caption" className="h-9 border border-line px-2 text-sm" placeholder="Caption" /><input name="tags" className="h-9 border border-line px-2 text-sm" placeholder="Tags" />
        <button className={btn} disabled={p}>{p ? "Uploading…" : "Upload image"}</button>
      </form>
      <p className="mt-1 text-xs text-stone">New images start as drafts. JPG, PNG or WebP, up to 5 MB. To publish an image, open Details to add a title and category and confirm you have the rights to it.</p>
      <Err e={e} />
    </li>);
}

export function Stats({ s, top }: { s: { published: number; drafts: number; pending: number; archived: number; saves: number; saving_customers: number }; top: { post_id: string; title: string | null; image_url: string; saves: number }[] }) {
  const cell = (label: string, n: number) => <div className="border border-line bg-paper p-4"><p className="text-xs uppercase tracking-wider text-stone">{label}</p><p className="display mt-1 text-3xl">{n}</p></div>;
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{cell("Published", s.published)}{cell("Drafts", s.drafts)}{cell("Awaiting approval", s.pending)}{cell("Saves by customers", s.saves)}{cell("Customers saving", s.saving_customers)}</div>
      <p className="mt-2 text-xs text-stone">Real counts only. Views, shares and booking conversions will appear here once those events are being recorded.</p>
      {top.length > 0 && <div className="mt-4"><p className="eyebrow mb-2">Most saved</p><div className="flex flex-wrap gap-3">{top.map((t) => (
        <div key={t.post_id} className="w-24">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={t.image_url} alt={t.title ?? ""} className="aspect-square w-full object-cover" /><p className="mt-1 truncate text-xs">{t.title ?? "Untitled"}</p><p className="text-xs text-stone">{t.saves} saves</p></div>))}</div></div>}
    </div>);
}

export type Pending = { id: string; image_url: string; title: string | null; description: string | null; artist: string | null; category: string | null; service: string | null; resubmitted: boolean };
export type Activity = { id: string; title: string | null; action: string; note: string | null; actor: string; at: string };
const ACTION: Record<string, string> = { submitted: "submitted for approval", withdrawn: "withdrawn", approved: "approved and published", rejected: "rejected", changes_requested: "asked for changes", published: "published", unpublished: "unpublished", archived: "archived", restored: "restored", draft: "saved as draft" };

export function ReviewQueue({ businessId, pending, activity }: { businessId: string; pending: Pending[]; activity: Activity[] }) {
  const [p, start] = useTransition(), [note, setNote] = useState<Record<string, string>>({}), [err, setErr] = useState<Record<string, string | undefined>>({});
  const decide = (id: string, d: "approve" | "reject" | "request_changes") => start(async () => { const r = await reviewPost(businessId, id, d, note[id] ?? ""); setErr((s) => ({ ...s, [id]: r.error })); });
  return (
    <div className="space-y-6">
      {pending.length === 0 ? <p className="border border-line bg-paper p-5 text-sm text-stone">Nothing is waiting for approval.</p> : (
        <ul className="grid gap-4 md:grid-cols-2">
          {pending.map((m) => (
            <li key={m.id} className="flex gap-4 border border-line bg-paper p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.image_url} alt={m.title ?? "Submission"} className="h-32 w-32 shrink-0 object-cover" />
              <div className="min-w-0 flex-1 space-y-2 text-sm">
                <p className="truncate font-medium">{m.title ?? "Untitled"} {m.resubmitted && <span className="ml-1 text-xs text-stone">(resubmitted)</span>}</p>
                <p className="text-xs text-stone">{[m.artist ? `By ${m.artist}` : null, m.category, m.service].filter(Boolean).join(" · ")}</p>
                {m.description && <p className="line-clamp-2 text-xs">{m.description}</p>}
                <input className="h-9 w-full border border-line bg-paper px-2 text-xs outline-none focus:border-ink" placeholder="Note to the team member (required to reject or request changes)" value={note[m.id] ?? ""} onChange={(x) => setNote({ ...note, [m.id]: x.target.value })} />
                <div className="flex flex-wrap gap-2">
                  <button className={`${btn} bg-ink text-ivory`} disabled={p} onClick={() => decide(m.id, "approve")}>Approve and publish</button>
                  <button className={btn} disabled={p} onClick={() => decide(m.id, "request_changes")}>Request changes</button>
                  <button className={`${btn} text-danger`} disabled={p} onClick={() => decide(m.id, "reject")}>Reject</button>
                </div>
                <Err e={err[m.id]} />
              </div>
            </li>))}
        </ul>)}
      {activity.length > 0 && (
        <div><p className="eyebrow mb-2">Recent portfolio activity</p>
          <ul className="divide-y divide-line border border-line bg-paper text-sm">{activity.map((a) => (
            <li key={a.id} className="flex flex-wrap justify-between gap-2 px-4 py-2"><span><strong>{a.actor}</strong> {ACTION[a.action] ?? a.action} &ldquo;{a.title ?? "Untitled"}&rdquo;{a.note ? <span className="text-stone"> — {a.note}</span> : null}</span>
              <span className="text-xs text-stone">{new Date(a.at).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })}</span></li>))}</ul></div>)}
    </div>);
}
