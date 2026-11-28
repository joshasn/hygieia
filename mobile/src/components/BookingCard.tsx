import { Image, Pressable, Text, View } from "react-native";
import { formatManilaDateTime, formatPHP } from "../config/locale";
import type { Booking, BookingStatus } from "../lib/data";
import { c, serif } from "../theme";

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending_payment: "Pending payment", confirmed: "Confirmed", completed: "Completed", cancelled_by_customer: "Cancelled",
  cancelled_by_business: "Cancelled by the business", no_show: "No show", refunded: "Refunded", expired: "Cancelled (payment not completed)",
};
const STATUS_COLOR: Partial<Record<BookingStatus, string>> = { confirmed: c.sage, pending_payment: c.clay, completed: c.ink, no_show: c.danger, cancelled_by_business: c.danger };

/** One line describing the money: no deposit / deposit paid / awaiting payment / refund. */
export function paymentSummary(b: Booking): string {
  const total = b.price_minor ?? 0;
  switch (b.payment_status) {
    case "pending": return `Deposit ${formatPHP(b.deposit_minor)} due`;
    case "failed": return `Payment not completed`;
    case "refund_pending": return `Refund of ${formatPHP(b.refund_due_minor)} on its way`;
    case "refunded": return "Refunded";
    case "forfeited": return `Deposit ${formatPHP(b.paid_minor)} not refundable`;
    case "paid": return b.paid_minor >= total && total > 0 ? "Paid in full" : `Deposit ${formatPHP(b.paid_minor)} paid · ${formatPHP(Math.max(total - b.paid_minor, 0))} due at the business`;
    default: return total > 0 ? "Pay at the business" : "No payment due";
  }
}

export function BusinessAvatar({ b, size = 44 }: { b: Booking["business"]; size?: number }) {
  if (b?.logo_url) return <Image source={{ uri: b.logo_url }} style={{ width: size, height: size, backgroundColor: c.sand }} />;
  return <View style={{ width: size, height: size, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Text style={{ fontFamily: serif, fontSize: size * 0.45, color: c.stone }}>{(b?.name ?? "?").trim().charAt(0).toUpperCase()}</Text></View>;
}

export function BookingCard({ b, onPress }: { b: Booking; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${b.service?.name ?? "Booking"} at ${b.business?.name ?? ""}`}
      style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <BusinessAvatar b={b.business} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={{ fontFamily: serif, fontSize: 18, color: c.ink }} numberOfLines={1}>{b.business?.name ?? "Business"}</Text>
          <Text style={{ color: c.stone, fontSize: 13 }} numberOfLines={1}>{b.service?.name ?? "Service"}{b.staff ? ` · with ${b.staff.display_name}` : ""}</Text>
        </View>
        <Text style={{ fontSize: 12, color: STATUS_COLOR[b.status] ?? c.stone, textAlign: "right", maxWidth: 110 }}>{STATUS_LABEL[b.status]}</Text>
      </View>
      <View style={{ height: 1, backgroundColor: c.line, marginVertical: 10 }} />
      <Text style={{ fontSize: 15 }}>{formatManilaDateTime(b.starts_at)}</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
        <Text style={{ color: c.stone, fontSize: 13 }}>{b.service?.duration_minutes ? `${b.service.duration_minutes} min` : ""}{b.price_minor ? ` · ${formatPHP(b.price_minor)}` : ""}</Text>
        <Text style={{ color: c.stone, fontSize: 12 }}>{b.reference}</Text>
      </View>
      <Text style={{ fontSize: 12, color: b.payment_status === "pending" || b.payment_status === "failed" ? c.clay : c.stone, marginTop: 6 }}>{paymentSummary(b)}</Text>
    </Pressable>
  );
}
