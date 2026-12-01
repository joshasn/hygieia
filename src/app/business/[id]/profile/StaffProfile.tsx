"use client";

import { useState, useTransition } from "react";
import { saveStaffProfile } from "../../manage";

export function StaffProfileForm({ businessId, staffId, bio, specialties }: { businessId: string; staffId: string; bio: string; specialties: string[] }) {
  const [b, setB] = useState(bio), [s, setS] = useState(specialties.join(", ")), [p, start] = useTransition(), [m, setM] = useState<{ ok?: string; error?: string }>();
  return (
    <form className="mt-6 space-y-4 border border-line bg-paper p-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveStaffProfile(businessId, staffId, b, s); setM(r.error ? { error: r.error } : { ok: "Saved." }); }); }}>
      <label className="block"><span className="eyebrow mb-1 block">About you ({b.length}/1000)</span><textarea className="min-h-28 w-full border border-line bg-paper p-3 text-sm outline-none focus:border-ink" maxLength={1000} value={b} onChange={(e) => setB(e.target.value)} /></label>
      <label className="block"><span className="eyebrow mb-1 block">Specialties (comma separated)</span><input className="h-10 w-full border border-line bg-paper px-3 text-sm outline-none focus:border-ink" value={s} onChange={(e) => setS(e.target.value)} /></label>
      {m?.error && <p role="alert" className="text-sm text-danger">{m.error}</p>}{m?.ok && <p className="text-sm text-sage">{m.ok}</p>}
      <button className="h-10 bg-ink px-5 text-sm text-ivory disabled:opacity-60" disabled={p}>{p ? "Saving…" : "Save profile"}</button>
    </form>);
}
