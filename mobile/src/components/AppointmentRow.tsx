import { Pressable, Text, View } from "react-native";
import { StatusBadge, BOOKING_TONE, tone, sp, radius } from "./biz";
import { formatManilaDateTime } from "../config/locale";
import type { BizAppointment } from "../lib/data";
import { c } from "../theme";

export const timeOf = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };

/** Compact appointment line: time rail, customer + service, professional, status. Left edge is tinted by status. */
export function AppointmentRow({ a, onPress, showDate = false, showStaff = true }: { a: BizAppointment; onPress: () => void; showDate?: boolean; showStaff?: boolean }) {
  const tn = tone[BOOKING_TONE[a.status]?.tone ?? "neutral"];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: "row", backgroundColor: pressed ? c.sand : c.paper, borderWidth: 1, borderColor: c.line, borderRadius: radius, marginBottom: sp.sm, overflow: "hidden" })}>
      <View style={{ width: 3, backgroundColor: tn.fg }} />
      <View style={{ width: showDate ? 96 : 76, paddingVertical: sp.md, paddingLeft: sp.md, justifyContent: "center" }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: c.ink }}>{timeOf(a.starts_at)}</Text>
        <Text style={{ fontSize: 11, color: c.stone }}>{showDate ? formatManilaDateTime(a.starts_at).split(",")[0] : `${Math.round((new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60000)} min`}</Text>
      </View>
      <View style={{ flex: 1, paddingVertical: sp.md, paddingRight: sp.md }}>
        <Text numberOfLines={1} style={{ fontSize: 14, color: c.ink }}>{a.customer?.full_name || "Customer"}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12, color: c.stone, marginTop: 1 }}>{a.service?.name ?? "Service"}{showStaff && a.staff ? ` · ${a.staff.display_name}` : ""}</Text>
      </View>
      <View style={{ justifyContent: "center", paddingRight: sp.md }}><StatusBadge status={a.status} /></View>
    </Pressable>
  );
}
