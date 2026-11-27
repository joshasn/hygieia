import { useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import { Button, Notice } from "./ui";
import { formatManilaDay, formatPHP, manilaDate, manilaToISO } from "../config/locale";
import { cancelBooking, fetchBusinessAppointments, fetchBusinessStats, markAppointment } from "../lib/data";
import { useAsync, useRealtime } from "../lib/hooks";
import { c } from "../theme";

export const hm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
export const STATUS_TEXT: Record<string, string> = { pending_payment: "Awaiting deposit", confirmed: "Confirmed", completed: "Completed", cancelled_by_customer: "Cancelled by customer", cancelled_by_business: "Cancelled by business", no_show: "No-show", refunded: "Refunded", expired: "Expired" };
const PAY: Record<string, string> = { none: "", pending: "Deposit pending", paid: "Deposit paid", failed: "Payment failed", refund_pending: "Refund due", refunded: "Refunded", forfeited: "Deposit kept" };
export { PAY as PAY_TEXT };

export function shiftDate(date: string, n: number) {
  return manilaDate(Math.round((new Date(`${date}T00:00:00+08:00`).getTime() - new Date(`${manilaDate(0)}T00:00:00+08:00`).getTime()) / 86400000) + n);
}

/** One day of bookings (live). RLS decides which bookings the viewer receives — owners/managers all, staff only their own. */
export function DayCalendar({ businessId, canCancel, canMark, showMoney }: { businessId: string; canCancel: boolean; canMark: boolean; showMoney: boolean }) {
  const [date, setDate] = useState(manilaDate(0));
  const from = manilaToISO(date, "00:00");
  const to = new Date(new Date(from).getTime() + 86400000).toISOString();
  const day = useAsync(() => fetchBusinessAppointments(businessId, from, to), [businessId, date]);
  const stats = useAsync(() => fetchBusinessStats(businessId, from, to), [businessId, date]);
  const refresh = () => { day.reload(); stats.reload(); };
  useRealtime("appointments", `business_id=eq.${businessId}`, refresh, `${businessId}-${date}`);
  const items = day.data ?? [];

  return (
    <View>
      <Text style={{ fontSize: 22, color: c.ink, marginBottom: 10 }}>{formatManilaDay(date)}</Text>
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
        <View style={{ flex: 1 }}><Button title="‹ Prev" variant="secondary" onPress={() => setDate(shiftDate(date, -1))} /></View>
        <View style={{ flex: 1 }}><Button title="Today" variant="secondary" onPress={() => setDate(manilaDate(0))} /></View>
        <View style={{ flex: 1 }}><Button title="Next ›" variant="secondary" onPress={() => setDate(shiftDate(date, 1))} /></View>
      </View>
      {stats.data && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        {([["Bookings", stats.data.total], ["Completed", stats.data.completed], ["Cancelled", stats.data.cancelled], ...(showMoney ? [["Deposits", formatPHP(stats.data.depositsMinor)]] : [])] as [string, string | number][]).map(([k, v]) => (
          <View key={k} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingVertical: 10, paddingHorizontal: 14, minWidth: 90 }}><Text style={{ fontSize: 11, color: c.stone }}>{k.toUpperCase()}</Text><Text style={{ fontSize: 18 }}>{v}</Text></View>))}
      </View>}
      {day.loading && !day.data ? <ActivityIndicator /> : items.length === 0 ? <Notice>No bookings on this day.</Notice> : items.map((a) => {
        const live = a.status === "confirmed" || a.status === "pending_payment";
        return (
          <View key={a.id} style={{ borderWidth: 1, borderColor: a.status === "confirmed" ? c.ink : c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10, opacity: live || a.status === "completed" ? 1 : 0.6 }}>
            <Text style={{ fontSize: 16 }}>{hm(a.starts_at)} – {hm(a.ends_at)} · {a.service?.name ?? "Service"}</Text>
            <Text style={{ fontSize: 13, color: c.stone, marginTop: 2 }}>{a.staff?.display_name ?? "—"} · {a.customer?.full_name || "Customer"}{a.customer?.phone ? ` · ${a.customer.phone}` : ""}</Text>
            <Text style={{ fontSize: 12, marginTop: 4, color: a.status === "confirmed" ? c.sage : c.stone }}>{STATUS_TEXT[a.status]}{showMoney && PAY[a.payment_status] ? ` · ${PAY[a.payment_status]}` : ""} · {a.reference}</Text>
            {a.notes ? <Text style={{ fontSize: 13, marginTop: 4 }}>“{a.notes}”</Text> : null}
            {a.status === "confirmed" && (canMark || canCancel) && <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {canMark && <><Button title="Completed" onPress={async () => { const r = await markAppointment(a.id, "completed"); if (r.error) Alert.alert("Not yet", r.error.message.replace(/^.*?:\s*/, "")); refresh(); }} />
                <Button title="No-show" variant="secondary" onPress={async () => { const r = await markAppointment(a.id, "no_show"); if (r.error) Alert.alert("Not yet", r.error.message.replace(/^.*?:\s*/, "")); refresh(); }} /></>}
              {canCancel && <Button title="Cancel" variant="secondary" onPress={() => Alert.alert("Cancel this booking?", "The customer is notified and any deposit is refunded in full.", [{ text: "Keep", style: "cancel" }, { text: "Cancel booking", style: "destructive", onPress: async () => { const r = await cancelBooking(a.id, "Cancelled by the business"); if (!r.ok) Alert.alert("Couldn't cancel", r.error.replace(/^.*?:\s*/, "")); refresh(); } }])} />}
            </View>}
          </View>); })}
    </View>
  );
}
