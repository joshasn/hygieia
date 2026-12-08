import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Card, Chip, Empty, H1, Muted, PrimaryButton, Problem } from "../../src/components/unifai/parts";
import { formatPHP } from "../../src/config/locale";
import { useAuth } from "../../src/lib/auth";
import { fetchUBusiness, placeOrder, requestQuote, verticalName, type Offer } from "../../src/lib/unifai";
import { useLoad } from "../../src/lib/useUnifai";
import { serif, u } from "../../src/theme";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const ETAS: { label: string; minutes: number | null }[] = [{ label: "As soon as ready", minutes: null }, { label: "In 30 min", minutes: 30 }, { label: "In 1 hour", minutes: 60 }, { label: "In 2 hours", minutes: 120 }];
const input = { borderWidth: 1, borderColor: u.edge, backgroundColor: u.card, borderRadius: 12, paddingHorizontal: 14, color: u.charcoal, fontSize: 15 } as const;

/** UNIFAI business: menu / products with a pickup cart, or services with a quote request. Beauty businesses use the HYGIEIA profile instead. */
export default function UBusiness() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { data, error, loading, reload } = useLoad(() => fetchUBusiness(String(slug)), [slug]);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: u.cream }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: data?.biz.name ?? "" }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {loading && !data ? <ActivityIndicator color={u.olive} style={{ marginTop: 40 }} /> : error ? (
          <View style={{ gap: 10 }}><Problem>We couldn&apos;t load this business. {error}</Problem><Pressable onPress={reload}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>Try again</Text></Pressable></View>
        ) : !data ? <Empty>This business isn&apos;t available.</Empty> : <Body d={data} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Body({ d }: { d: NonNullable<Awaited<ReturnType<typeof fetchUBusiness>>> }) {
  const { biz, offers, hours } = d;
  const orderable = biz.vertical === "food" || biz.vertical === "shopping";
  return (
    <>
      <Muted>{verticalName(biz.vertical)}{biz.city ? ` · ${biz.city}` : ""}</Muted>
      <View style={{ marginTop: 4 }}><H1>{biz.name}</H1></View>
      {biz.description ? <Text style={{ marginTop: 10, color: u.charcoal, lineHeight: 21, fontSize: 15 }}>{biz.description}</Text> : null}
      {orderable ? <OrderSection businessId={biz.id} heading={biz.vertical === "food" ? "Menu" : "Products"} offers={offers} /> : <ServicesSection businessId={biz.id} offers={offers} />}
      {hours.length > 0 && (
        <View style={{ marginTop: 28 }}>
          <Text style={{ fontFamily: serif, fontSize: 20, color: u.charcoal, marginBottom: 10 }}>Opening hours</Text>
          {hours.map((h) => (
            <View key={h.weekday} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 }}>
              <Text style={{ color: u.muted }}>{DAYS[h.weekday]}</Text><Text style={{ color: u.charcoal }}>{h.closed || !h.opens || !h.closes ? "Closed" : `${t12(h.opens)} – ${t12(h.closes)}`}</Text>
            </View>))}
        </View>)}
    </>
  );
}

function OrderSection({ businessId, heading, offers }: { businessId: string; heading: string; offers: Offer[] }) {
  const router = useRouter(); const { session } = useAuth();
  const [qty, setQty] = useState<Record<string, number>>({}); const [eta, setEta] = useState<number | null>(null); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false); const [rid, setRid] = useState<string | null>(null);
  const bump = (id: string, d: number) => { setDone(false); setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(50, (q[id] ?? 0) + d)) })); };
  const chosen = useMemo(() => offers.filter((o) => (qty[o.id] ?? 0) > 0), [offers, qty]);
  const total = chosen.reduce((s, o) => s + (o.priceMinor ?? 0) * qty[o.id], 0);

  async function submit() {
    if (!session) { router.push("/login"); return; }
    setBusy(true); setErr(null);
    const r = await placeOrder(businessId, chosen.map((o) => ({ kind: o.kind as "menu" | "product", id: o.id, qty: qty[o.id] })), eta ? new Date(Date.now() + eta * 60000) : null, note);
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setQty({}); setNote(""); setDone(true); setRid(r.id ?? null);
  }
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={{ fontFamily: serif, fontSize: 20, color: u.charcoal, marginBottom: 10 }}>{heading}</Text>
      {offers.length === 0 ? <Empty>Nothing listed yet.</Empty> : offers.map((o) => (
        <Card key={o.id} style={{ marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: u.charcoal, fontWeight: "600" }}>{o.name} <Text style={{ fontWeight: "400", color: u.muted }}>· {formatPHP(o.priceMinor ?? 0)}</Text></Text>
            {o.description ? <Muted>{o.description}</Muted> : null}
            {o.meta.length > 0 && <Muted style={{ fontSize: 12 }}>{o.meta.join(" · ")}</Muted>}
          </View>
          {o.unavailable ? <Text style={{ fontSize: 12, color: u.muted }}>Unavailable</Text> : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Pressable accessibilityLabel={`Remove one ${o.name}`} disabled={!qty[o.id]} onPress={() => bump(o.id, -1)} style={{ width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: u.edge, alignItems: "center", justifyContent: "center", opacity: qty[o.id] ? 1 : 0.4 }}><Ionicons name="remove" size={16} color={u.charcoal} /></Pressable>
              <Text style={{ width: 18, textAlign: "center", color: u.charcoal }}>{qty[o.id] ?? 0}</Text>
              <Pressable accessibilityLabel={`Add one ${o.name}`} onPress={() => bump(o.id, 1)} style={{ width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: u.olive, alignItems: "center", justifyContent: "center" }}><Ionicons name="add" size={16} color={u.oliveDark} /></Pressable>
            </View>)}
        </Card>))}

      <Card style={{ marginTop: 14, gap: 12, backgroundColor: u.cream }}>
        <Text style={{ fontWeight: "600", color: u.charcoal }}>Pickup order</Text>
        {chosen.length === 0 && !done ? <Muted>Choose items above to start an order.</Muted> : null}
        {chosen.length > 0 && (
          <>
            {chosen.map((o) => <View key={o.id} style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ color: u.charcoal }}>{qty[o.id]} × {o.name}</Text><Text style={{ color: u.charcoal }}>{formatPHP((o.priceMinor ?? 0) * qty[o.id])}</Text></View>)}
            <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: u.edge, paddingTop: 8 }}><Text style={{ fontWeight: "600", color: u.charcoal }}>Estimated total</Text><Text style={{ fontWeight: "600", color: u.charcoal }}>{formatPHP(total)}</Text></View>
            <Muted>When will you arrive? The business may adjust the ready time.</Muted>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{ETAS.map((e) => <Chip key={e.label} label={e.label} on={eta === e.minutes} onPress={() => setEta(e.minutes)} />)}</View>
            <TextInput value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={u.muted} maxLength={500} multiline style={{ ...input, minHeight: 56, paddingTop: 12 }} accessibilityLabel="Order note" />
            <PrimaryButton title={session ? "Place pickup order" : "Sign in to order"} onPress={submit} busy={busy} />
            <Muted style={{ fontSize: 12 }}>Pay at pickup. The final total is calculated when you place the order.</Muted>
          </>)}
        {err && <Problem>{err}</Problem>}
        {done && <Text accessibilityRole="alert" style={{ color: u.oliveDark, fontSize: 14, lineHeight: 20 }}>Order placed. The business will confirm it. Follow it under Orders.</Text>}
        {done && rid && <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/receipt/[kind]/[id]", params: { kind: "order", id: rid } })}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>View receipt</Text></Pressable>}
      </Card>
    </View>
  );
}

function ServicesSection({ businessId, offers }: { businessId: string; offers: Offer[] }) {
  const router = useRouter(); const { session } = useAuth();
  const [serviceId, setServiceId] = useState<string | null>(offers[0]?.id ?? null); const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false); const [qid, setQid] = useState<string | null>(null);
  async function send() {
    if (!session) { router.push("/login"); return; }
    if (details.trim().length < 10) { setErr("Describe what you need in at least 10 characters."); return; }
    setBusy(true); setErr(null);
    const r = await requestQuote(businessId, session.user.id, serviceId, details);
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    setDetails(""); setDone(true); setQid(r.id ?? null);
  }
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={{ fontFamily: serif, fontSize: 20, color: u.charcoal, marginBottom: 10 }}>Services</Text>
      {offers.length === 0 ? <Empty>Nothing listed yet.</Empty> : offers.map((o) => (
        <Card key={o.id} style={{ marginBottom: 8, gap: 2 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}><Text style={{ color: u.charcoal, fontWeight: "600", flex: 1 }}>{o.name}</Text><Text style={{ color: u.charcoal }}>{o.priceMinor === null ? "Quotation required" : formatPHP(o.priceMinor)}</Text></View>
          {o.description ? <Muted>{o.description}</Muted> : null}
          <Muted style={{ fontSize: 12 }}>{o.meta.join(" · ")}</Muted>
        </Card>))}
      <Card style={{ marginTop: 14, gap: 12, backgroundColor: u.cream }}>
        <Text style={{ fontWeight: "600", color: u.charcoal }}>Request a quote</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {offers.map((o) => <Chip key={o.id} label={o.name} on={serviceId === o.id} onPress={() => { setServiceId(o.id); setDone(false); }} />)}
          <Chip label="Something else" on={serviceId === null} onPress={() => setServiceId(null)} />
        </View>
        <TextInput value={details} onChangeText={(t) => { setDetails(t); setDone(false); }} placeholder="Describe the job, size, location and anything we should know." placeholderTextColor={u.muted} maxLength={1500} multiline accessibilityLabel="Request details" style={{ ...input, minHeight: 100, paddingTop: 12 }} />
        <PrimaryButton title={session ? "Send request" : "Sign in to send"} onPress={send} busy={busy} />
        <Muted style={{ fontSize: 12 }}>Quotes are free. Nothing is charged when you send a request.</Muted>
        {err && <Problem>{err}</Problem>}
        {done && <Text accessibilityRole="alert" style={{ color: u.oliveDark, fontSize: 14, lineHeight: 20 }}>Request sent. The business will reply with a quote. Follow it under Orders.</Text>}
        {done && qid && <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/receipt/[kind]/[id]", params: { kind: "quote", id: qid } })}><Text style={{ color: u.oliveDark, textDecorationLine: "underline" }}>View receipt</Text></Pressable>}
      </Card>
    </View>
  );
}
