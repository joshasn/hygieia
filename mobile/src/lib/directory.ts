import { supabase } from "./supabase";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type StaffExtra = { services: string[]; availability: string };

/** Per-professional assigned services and a one-line availability summary, from the real schedule tables. */
export async function fetchStaffExtras(staffIds: string[]): Promise<Record<string, StaffExtra>> {
  const out: Record<string, StaffExtra> = {};
  if (staffIds.length === 0) return out;
  const [links, sched] = await Promise.all([
    supabase.from("service_staff").select("staff_id, services(name)").in("staff_id", staffIds),
    supabase.from("staff_schedules").select("staff_id, weekday, opens, closes, is_off").in("staff_id", staffIds),
  ]);
  staffIds.forEach((id) => { out[id] = { services: [], availability: "Follows business hours" }; });
  ((links.data ?? []) as any[]).forEach((r) => { const n = r.services?.name; if (n) out[r.staff_id]?.services.push(n); });
  const by = new Map<string, any[]>();
  ((sched.data ?? []) as any[]).forEach((r) => by.set(r.staff_id, [...(by.get(r.staff_id) ?? []), r]));
  by.forEach((rows, id) => {
    const working = rows.filter((r) => !r.is_off && r.opens).sort((a, b) => a.weekday - b.weekday);
    if (working.length === 0) { out[id].availability = "No working days set"; return; }
    const hm = (s: string) => s.slice(0, 5);
    out[id].availability = `${working.map((r) => DOW[r.weekday]).join(", ")} · ${hm(working[0].opens)}–${hm(working[0].closes)}`;
  });
  return out;
}
