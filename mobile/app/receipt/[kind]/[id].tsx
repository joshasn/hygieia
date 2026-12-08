import { useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Share, Text, View } from "react-native";
import { Card, Empty, Muted, PrimaryButton, Problem } from "../../../src/components/unifai/parts";
import { formatPHP } from "../../../src/config/locale";
import { useAuth } from "../../../src/lib/auth";
import { fetchReceipt, statusLabel, type Receipt } from "../../../src/lib/unifai";
import { useLoad } from "../../../src/lib/useUnifai";
import { serif, u } from "../../../src/theme";

const stamp = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const row = (k: string, v: string) => (
  <View accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, gap: 12 }}>
    <Text style={{ color: u.muted, fontSize: 14 }}>{k}</Text><Text style={{ color: u.charcoal, fontSize: 14, flexShrink: 1, textAlign: "right" }}>{v}</Text>
  </View>
);
const payNote = (r: Receipt) => r.kind === "order"
  ? (r.status === "cancelled" ? "This order was cancelled. Nothing is due." : "Payment is due at pickup. This receipt confirms the order was placed; it does not show a payment.")
  : "Quotes are free. Nothing is due for sending a request.";
const asText = (r: Receipt) => [
  `UNIFAI ${r.kind === "order" ? "pickup order" : "quote request"} receipt`, r.business + (r.city ? `, ${r.city}` : ""), `Reference: ${r.reference}`, `Status: ${statusLabel(r.status)}`,
  `${r.kind === "order" ? "Placed" : "Sent"}: ${stamp(r.createdAt)}`, r.when ? `${r.kind === "order" ? "Pickup" : "Preferred date"}: ${r.kind === "order" ? stamp(r.when) : r.when}` : "",
  ...r.lines.map((l) => `${l.qty} × ${l.name}  ${formatPHP(l.unitMinor * l.qty)}`),
  r.totalMinor != null ? `${r.kind === "order" ? "Total" : "Quoted"}: ${formatPHP(r.totalMinor)}` : "", r.kind === "quote" && r.note ? `Request: ${r.note}` : "", payNote(r),
].filter(Boolean).join("\n");

/** One receipt per order or quote request: reference, items, totals, status and what is (not) paid. Shareable as plain text. */
export default function ReceiptScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>(); const { session, loading: authLoading } = useAuth();
  const uid = session?.user.id ?? null; const k = kind === "order" || kind === "quote" ? kind : null;
  const { data, error, loading, reload } = useLoad(async () => (uid && k ? fetchReceipt(k, String(id), uid) : null), [uid, k, id]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: u.cream }} contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
      {authLoading || (loading && !data) ? <ActivityIndicator color={u.olive} style={{ marginTop: 40 }} /> : !uid ? <Empty>Sign in to view this receipt.</Empty>
        : error ? <View style={{ gap: 10 }}><Problem>We couldn&apos;t load this receipt. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        : !data ? <Empty>Receipt not found.</Empty> : (
          <Card style={{ padding: 20, gap: 4 }}>
            <Text style={{ fontSize: 11, letterSpacing: 2, color: u.muted }}>{data.kind === "order" ? "PICKUP ORDER RECEIPT" : "QUOTE REQUEST RECEIPT"}</Text>
            <Text accessibilityRole="header" style={{ fontFamily: serif, fontSize: 26, color: u.charcoal, marginTop: 2 }}>{data.business}</Text>
            {data.city ? <Muted>{data.city}</Muted> : null}
            <View style={{ marginTop: 12 }}>
              {row("Reference", data.reference)}{row("Status", statusLabel(data.status))}{row(data.kind === "order" ? "Placed" : "Sent", stamp(data.createdAt))}
              {data.when ? row(data.kind === "order" ? "Pickup time" : "Preferred date", data.kind === "order" ? stamp(data.when) : data.when) : null}
              {data.service ? row("Service", data.service) : null}
            </View>
            {data.kind === "order" ? (
              <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: u.edge, paddingTop: 8 }}>
                {data.lines.map((l, i) => <View key={i} accessible accessibilityLabel={`${l.qty} times ${l.name}, ${formatPHP(l.unitMinor * l.qty)}`} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}><Text style={{ color: u.charcoal, flex: 1 }}>{l.qty} × {l.name}</Text><Text style={{ color: u.charcoal }}>{formatPHP(l.unitMinor * l.qty)}</Text></View>)}
                <View accessible accessibilityLabel={`Total ${formatPHP(data.totalMinor ?? 0)}`} style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: u.edge, marginTop: 6, paddingTop: 8 }}><Text style={{ fontWeight: "600", color: u.charcoal }}>Total</Text><Text style={{ fontWeight: "600", color: u.charcoal }}>{formatPHP(data.totalMinor ?? 0)}</Text></View>
                {data.note ? <Muted style={{ marginTop: 8 }}>Your note: {data.note}</Muted> : null}
              </View>
            ) : (
              <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: u.edge, paddingTop: 8, gap: 6 }}>
                <Text accessibilityRole="header" style={{ fontWeight: "600", color: u.charcoal }}>Your request</Text>
                <Text style={{ color: u.charcoal, lineHeight: 20 }}>{data.note}</Text>
                <Text style={{ color: u.charcoal }}>Quoted price: {data.totalMinor != null ? formatPHP(data.totalMinor) : "Not quoted yet"}</Text>
              </View>
            )}
            <View style={{ marginTop: 14, backgroundColor: u.oliveSoft, borderRadius: 12, padding: 12 }}><Text style={{ color: u.oliveDark, fontSize: 13, lineHeight: 18 }}>{payNote(data)}</Text></View>
            <Muted style={{ marginTop: 10, fontSize: 12 }}>This is not a tax invoice. Keep your reference to talk to the business about this {data.kind === "order" ? "order" : "request"}.</Muted>
            <View style={{ marginTop: 14 }}><PrimaryButton title="Share receipt" onPress={() => { void Share.share({ message: asText(data) }); }} /></View>
          </Card>)}
    </ScrollView>
  );
}
