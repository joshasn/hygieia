import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export type Workspace = {
  business_id: string; name: string; slug: string; status: string; is_published: boolean;
  role: "owner" | "manager" | "staff"; permissions: string[]; staff_id: string | null;
};

/** Manila is UTC+8 with no DST. Returns [start, end) of the Manila calendar day containing `ref`, as ISO strings. */
export function manilaDay(ref = new Date(), offsetDays = 0) {
  const OFF = 8 * 3600000;
  const dayStart = Math.floor((ref.getTime() + OFF) / 86400000) * 86400000 - OFF + offsetDays * 86400000;
  return { from: new Date(dayStart).toISOString(), to: new Date(dayStart + 86400000).toISOString() };
}
export function manilaMonth(ref = new Date()) {
  const OFF = 8 * 3600000;
  const m = new Date(ref.getTime() + OFF);
  const start = Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), 1) - OFF;
  const end = Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1) - OFF;
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

/**
 * Workspaces the signed-in user may open. `my_workspaces()` is keyed to auth.uid() in the database, so pending applicants
 * and removed members get nothing back. Redirects to the business login when there is no session.
 */
export async function getWorkspaces() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();       // revalidates the token with Supabase Auth
  if (!user) redirect("/business/login");
  const { data } = await supabase.rpc("my_workspaces");
  return { user, supabase, workspaces: (data ?? []) as Workspace[] };
}

/** Server-side gate for every /business/[id] route: 404-style redirect unless the user is a member of THIS business. */
export async function requireWorkspace(id: string) {
  const ctx = await getWorkspaces();
  const ws = ctx.workspaces.find((w) => w.business_id === id);
  if (!ws) redirect("/business?denied=1");
  return { ...ctx, ws, can: (p: string) => ws.permissions.includes(p) };
}

const OFF = 8 * 3600000;
export const pad = (n: number) => String(n).padStart(2, "0");
/** "YYYY-MM-DD" for the Manila calendar day containing `d`. */
export function manilaYMD(d = new Date()) { const m = new Date(d.getTime() + OFF); return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}`; }
export function validYMD(s: string | undefined) { return s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : manilaYMD(); }
/** Manila midnight of a YYYY-MM-DD as a Date. */
export const manilaMidnight = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) - OFF);
export function addDaysYMD(ymd: string, n: number) { return manilaYMD(new Date(manilaMidnight(ymd).getTime() + n * 86400000 + 12 * 3600000)); }
/** Manila hour/minute and weekday (0 = Sunday) of an instant. */
export function manilaParts(iso: string) { const m = new Date(new Date(iso).getTime() + OFF); return { h: m.getUTCHours(), min: m.getUTCMinutes(), dow: m.getUTCDay(), ymd: `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}` }; }

export type RangeKey = "today" | "yesterday" | "7d" | "30d" | "custom";
/** Date filter shared by Overview and Payments. All boundaries are Manila midnights; `to` is exclusive. */
export function parseRange(sp: { range?: string; from?: string; to?: string }) {
  const today = manilaYMD();
  let key: RangeKey = (["today", "yesterday", "7d", "30d", "custom"] as const).includes(sp.range as RangeKey) ? (sp.range as RangeKey) : "7d";
  let from = addDaysYMD(today, -6), to = addDaysYMD(today, 1);
  if (key === "today") from = today;
  if (key === "yesterday") { from = addDaysYMD(today, -1); to = today; }
  if (key === "30d") from = addDaysYMD(today, -29);
  if (key === "custom") {
    const f = validYMD(sp.from), t = validYMD(sp.to ?? sp.from);
    if (sp.from && sp.to && f <= t) { from = f; to = addDaysYMD(t, 1); } else key = "7d";
  }
  const days = Math.round((manilaMidnight(to).getTime() - manilaMidnight(from).getTime()) / 86400000);
  return { key, from, to, days: Math.min(days, 92), fromISO: manilaMidnight(from).toISOString(), toISO: manilaMidnight(to).toISOString(), today };
}
