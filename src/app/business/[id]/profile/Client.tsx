"use client";

import { useState, useTransition } from "react";
import { saveProfile, type ProfileInput } from "../../manage";

const field = "h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink";
export function ProfileForm({ businessId, initial, canPublish }: { businessId: string; initial: ProfileInput; canPublish: boolean }) {
  const [v, setV] = useState(initial), [pending, start] = useTransition(), [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const set = (k: keyof ProfileInput, x: string | boolean) => setV({ ...v, [k]: x });
  const text = (k: keyof ProfileInput, label: string, extra = "") => <label className={`block ${extra}`}><span className="eyebrow mb-1 block">{label}</span><input className={field} value={v[k] as string} onChange={(e) => set(k, e.target.value)} /></label>;
  return (
    <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); setMsg(undefined); start(async () => { const r = await saveProfile(businessId, v); setMsg(r.error ? { error: r.error } : { ok: "Saved. The marketplace listing is updated." }); }); }}>
      <div className="grid gap-4 border border-line bg-paper p-5 sm:grid-cols-2">
        {text("name", "Business name", "sm:col-span-2")}{text("tagline", "Tagline", "sm:col-span-2")}
        <label className="block sm:col-span-2"><span className="eyebrow mb-1 block">Description</span><textarea className="min-h-28 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink" value={v.description} onChange={(e) => set("description", e.target.value)} /></label>
        {text("phone", "Mobile / phone (PH)")}{text("email", "Contact email")}
      </div>
      <div className="grid gap-4 border border-line bg-paper p-5 sm:grid-cols-2">
        <p className="eyebrow sm:col-span-2">Address (public: city and barangay only; the exact pin is set in Business Location in the app)</p>
        {text("region", "Region")}{text("province", "Province")}{text("city", "City / municipality")}{text("barangay", "Barangay")}
      </div>
      {canPublish && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.isPublished} onChange={(e) => set("isPublished", e.target.checked)} />Published in the customer marketplace</label>}
      {msg?.error && <p role="alert" className="text-sm text-danger">{msg.error}</p>}{msg?.ok && <p className="text-sm text-sage">{msg.ok}</p>}
      <button className="h-10 bg-ink px-5 text-sm text-ivory disabled:opacity-60" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button>
    </form>);
}
