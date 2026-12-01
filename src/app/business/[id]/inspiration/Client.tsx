"use client";

import { useRef, useState, useTransition } from "react";
import { addCategory, deleteCategory, deleteMedia, deleteStyle, saveStyle, setMediaPublished, setStylePublished, uploadInspirationImage } from "../../inspiration";

const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
const btn = "h-9 border border-line px-3 text-sm hover:border-ink disabled:opacity-50";
type Cat = { id: string; name: string }; type Svc = { id: string; name: string };
export type Media = { id: string; image_url: string; caption: string | null; tags: string[]; is_published: boolean };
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

export function StyleCard({ businessId, style, cats, services }: { businessId: string; style: Style; cats: Cat[]; services: Svc[] }) {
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
            <img src={m.image_url} alt={m.caption ?? style.name} className={`aspect-square w-full object-cover ${m.is_published ? "" : "opacity-60"}`} />
            <figcaption className="space-y-1 p-2 text-xs"><p className="truncate">{m.caption ?? "No caption"}</p>
              <div className="flex gap-2"><button className="underline" disabled={p} onClick={() => run(() => setMediaPublished(businessId, m.id, !m.is_published))}>{m.is_published ? "Unpublish" : "Publish"}</button>
                <button className="text-danger underline" disabled={p} onClick={() => window.confirm("Delete this image?") && run(() => deleteMedia(businessId, m.id))}>Delete</button></div></figcaption>
          </figure>))}
      </div>
      <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); const fd = new FormData(ev.currentTarget); fd.set("styleId", style.id);
        start(async () => { const r = await uploadInspirationImage(businessId, fd); setE(r.error); if (!r.error) { ev.currentTarget?.reset(); if (file.current) file.current.value = ""; } }); }}>
        <input ref={file} type="file" name="file" accept="image/jpeg,image/png,image/webp" className="text-sm" required />
        <input name="caption" className="h-9 border border-line px-2 text-sm" placeholder="Caption" /><input name="tags" className="h-9 border border-line px-2 text-sm" placeholder="Tags" />
        <button className={btn} disabled={p}>{p ? "Uploading…" : "Upload image"}</button>
      </form>
      <p className="mt-1 text-xs text-stone">New images start as drafts. JPG, PNG or WebP, up to 5 MB. Only images you publish are visible to customers.</p>
      <Err e={e} />
    </li>);
}
