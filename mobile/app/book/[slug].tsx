import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDay, formatPHP, manilaDate } from "../../src/config/locale";
import { useAuth } from "../../src/lib/auth";
import {
  BOOKING_REASONS, cancelBooking, createBooking, fetchAvailableSlots, fetchBookingSettings, fetchBusiness, fetchServiceStaff, fetchStaff, startCheckout, type Slot, type Service,
} from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { attachBookingReferences, fetchPost } from "../../src/lib/inspiration-browse";
import { PreferencesForm } from "../../src/components/PreferencesForm";
import { bookAgainDraft } from "../../src/lib/history-core";
import { fetchPreferences, clearDraft, clearFlow, draftHasContent, emptyDraft, fetchServiceCategory, imageCount, loadDraft, loadFlow, savePreferences, saveDraft, saveFlow, type Draft } from "../../src/lib/preferences";
import { shareWithBooking } from "../../src/lib/studio";
import { c } from "../../src/theme";

const hm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 8 * 3600000); const h = d.getUTCHours(), m = d.getUTCMinutes(); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const newKey = () => `bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function depositFor(price: number, s: { deposit_type: string; deposit_value: number } | null | undefined) {
  if (!s || price <= 0) return 0;
  if (s.deposit_type === "full") return price;
  if (s.deposit_type === "fixed") return Math.min(s.deposit_value, price);
  if (s.deposit_type === "percentage") return Math.round((price * s.deposit_value) / 100);
  return 0;
}

export default function Book() {
  const { slug, post: postParam, service: serviceParam, generation: genParam, again: againParam } = useLocalSearchParams<{ slug: string; post?: string; service?: string; generation?: string; again?: string }>();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const biz = useAsync(() => fetchBusiness(String(slug)), [slug]);
  const b = biz.data?.business;
  const settings = useAsync(() => (b && !b.sample ? fetchBookingSettings(b.id) : Promise.resolve(null)), [b?.id]);
  const staffQ = useAsync(() => (b && !b.sample ? fetchStaff(b.id) : Promise.resolve([])), [b?.id]);
  const svcStaff = useAsync(() => (b ? fetchServiceStaff(b.services.map((s) => s.id)) : Promise.resolve({} as Record<string, string[]>)), [b?.id]);

  const [service, setService] = useState<Service>();
  // Optional "look" attached to this booking: a published post (from Inspiration) and/or the customer's own private photos. Shared with this business only.
  const [postId, setPostId] = useState<string | null>(postParam ? String(postParam) : null);
  const attachedPost = useAsync(() => (postId ? fetchPost(postId) : Promise.resolve(null)), [postId]);
  // Optional pre-appointment preferences (style, options, reference images, notes). Skippable; never needed to book.
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  // Private images (own photos and AI designs) are shared with the business only after an explicit yes.
  const [shareOk, setShareOk] = useState(false);
  const privateCount = draft.refIds.length + draft.designIds.length;
  useEffect(() => { if (privateCount === 0) setShareOk(false); }, [privateCount]);
  const [prefOpen, setPrefOpen] = useState(false);
  const [category, setCategory] = useState("other");
  const draftReady = useRef(false);
  const preset = useRef(false);
  useEffect(() => {
    if (preset.current || !b || !serviceParam) return;
    const s = b.services.find((x) => x.id === serviceParam);
    if (s) { preset.current = true; setService(s); }
  }, [b, serviceParam]);
  const [staffId, setStaffId] = useState<string | null>(null);      // null = any professional
  const flowRestored = useRef(false);
  const [date, setDate] = useState(manilaDate(0));
  const [slots, setSlots] = useState<Slot[]>();
  const [slot, setSlot] = useState<Slot>();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [alts, setAlts] = useState<Slot[]>([]);
  const keyRef = useRef(newKey());
  const picked = useRef(false);            // once the customer picks a day themselves, never auto-jump over it
  const [hint, setHint] = useState<string>();

  useEffect(() => { if (!authLoading && !session) router.replace("/login"); }, [authLoading, session, router]);

  // Coming back from AI Studio (or a restart): put the customer back where they were.
  useEffect(() => {
    if (flowRestored.current || !b || b.sample || serviceParam) return;
    flowRestored.current = true;
    loadFlow(b.id).then((fl) => {
      if (!fl) return; const s = b.services.find((x) => x.id === fl.serviceId); if (!s) return;
      picked.current = true; preset.current = true; setService(s); setStaffId(fl.staffId); setDate(fl.date);
      if (fl.slotStart) setPendingSlot(fl.slotStart);
    });
  }, [b, serviceParam]);
  const [pendingSlot, setPendingSlot] = useState<string | null>(null);
  useEffect(() => { if (pendingSlot && slots) { const m = slots.find((x) => x.slot_start === pendingSlot); if (m) setSlot(m); setPendingSlot(null); } }, [pendingSlot, slots]);
  useEffect(() => { if (b && service) saveFlow(b.id, { serviceId: service.id, staffId, date, slotStart: slot?.slot_start ?? null }); }, [b, service, staffId, date, slot]);
  // Preferences draft per business + service, kept on the phone until the booking is made.
  useEffect(() => {
    if (!b || !service) return; draftReady.current = false;
    fetchServiceCategory(service.id).then(setCategory);
    loadDraft(b.id, service.id).then((d) => {
      // A design coming from "Find a professional for this look" is attached as a private reference (still needs the customer's consent below).
      const base = d ?? emptyDraft(); const gid = genParam ? String(genParam) : null;
      const withGen = gid && !base.designIds.includes(gid) ? { ...base, designIds: [...base.designIds, gid] } : base;
      // "Book again": start from the earlier appointment's preferences, but only when nothing newer is already drafted. Photos are never copied.
      const prior = againParam && !draftHasContent(base) ? fetchPreferences(String(againParam)) : Promise.resolve(null);
      prior.then((p) => {
        const next = p ? { ...withGen, ...bookAgainDraft(p) } : withGen;
        setDraft(next); if (draftHasContent(next)) setPrefOpen(true); draftReady.current = true;
      });
    });
  }, [b, service, genParam, againParam]);
  useEffect(() => { if (b && service && draftReady.current) saveDraft(b.id, service.id, draft); }, [b, service, draft]);

  const staff = staffQ.data ?? [];
  const eligible = useMemo(() => (service ? staff.filter((m) => !svcStaff.data?.[service.id] || svcStaff.data[service.id].includes(m.id)) : []), [service, staff, svcStaff.data]);

  // availability always comes from the server
  useEffect(() => {
    if (!b || !service) return;
    setSlots(undefined); setSlot(undefined); setAlts([]); setError(undefined);
    fetchAvailableSlots(b.id, service.id, date, staffId).then(setSlots);
  }, [b, service, date, staffId]);
  // Jump to the first day that actually has times (e.g. skip a closed Sunday or a day off)
  useEffect(() => {
    if (!b || !service) return;
    let cancelled = false;
    if (picked.current) return;
    setHint(undefined);
    (async () => {
      for (let i = 0; i < 21; i++) {
        const d = manilaDate(i);
        const found = await fetchAvailableSlots(b.id, service.id, d, staffId);
        if (cancelled || picked.current) return;
        if (found.length > 0) {
          if (i > 0) setHint(`${i === 1 ? "Today has no openings" : `The next ${i} days have no openings`}. Showing the first available day: ${formatManilaDay(d)}.`);
          setDate(d);
          return;
        }
      }
      setHint("No availability in the next 3 weeks for this selection. Try another professional, or check back later.");
    })();
    return () => { cancelled = true; };
  }, [b, service, staffId]);
  useEffect(() => { keyRef.current = newKey(); }, [service?.id, staffId, slot?.slot_start]);   // a new choice is a new booking attempt

  // collapse (time) → one chip per start time when "any professional"
  const times = useMemo(() => {
    const seen = new Map<string, Slot>();
    (slots ?? []).forEach((s) => { if (!seen.has(s.slot_start)) seen.set(s.slot_start, s); });
    return [...seen.values()];
  }, [slots]);

  if (biz.loading || authLoading) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!b || b.sample) return <View style={{ padding: 24 }}><Text>This business can&apos;t be booked.</Text></View>;

  const price = service?.price_minor ?? 0;
  const deposit = depositFor(price, settings.data);
  const paused = settings.data?.bookings_paused || settings.data?.instant_booking_enabled === false;

  /** Written only now that the booking exists. Nothing here can fail the booking: problems are reported, never thrown. */
  async function savePreferencesAfterBooking(appointmentId: string) {
    const posts = [...new Set([...(postId && attachedPost.data ? [postId] : []), ...draft.postIds])];
    let problem = false;
    // Private images go to the business only with the customer's explicit agreement (the booking button is disabled without it; this is a second guard).
    const refs = shareOk ? draft.refIds : [];
    try { if (posts.length || refs.length) await attachBookingReferences(appointmentId, posts, refs); } catch { problem = true; }
    for (const g of shareOk ? draft.designIds : []) { try { await shareWithBooking(appointmentId, g); } catch { problem = true; } }
    if (draft.styles.length || Object.keys(draft.options).length || draft.expectation || draft.notes.trim() || imageCount(draft) > 0) {
      const sv = await savePreferences(appointmentId, draft); if (!sv.ok) problem = true;
    }
    if (service) { await clearDraft(b!.id, service.id); }
    await clearFlow(b!.id);
    if (problem) Alert.alert("Booking confirmed", "Your booking is confirmed, but some preferences couldn't be saved. You can add them from your booking page.");
  }

  async function confirm() {
    if (!service || !slot || !session) return;
    setBusy(true); setError(undefined); setAlts([]);
    const r = await createBooking({ businessId: b!.id, serviceId: service.id, staffId, startISO: slot.slot_start, idempotencyKey: keyRef.current, notes });
    if (!r.ok) {
      setBusy(false);
      setError(BOOKING_REASONS[r.reason ?? ""] ?? "We couldn't complete that booking. Please try again.");
      setAlts(r.alternatives ?? []);
      fetchAvailableSlots(b!.id, service.id, date, staffId).then(setSlots);
      return;
    }
    // Attach the look only now that the booking exists. If payment later fails or the booking is cancelled, the database removes it.
    if (r.appointment_id) await savePreferencesAfterBooking(r.appointment_id);
    if (r.requires_payment && r.appointment_id) {
      const co = await startCheckout(r.appointment_id);
      if ("error" in co) {
        // We can't take the deposit, so don't hold the slot hostage.
        await cancelBooking(r.appointment_id, "payment unavailable");
        setBusy(false);
        setError(co.error === "payments_not_configured" ? "Online payment isn't available yet for this business, so this booking couldn't be completed." : "We couldn't start the payment. Your time slot was released — please try again.");
        return;
      }
      setBusy(false);
      router.replace({ pathname: "/booking/[id]", params: { id: r.appointment_id } });
      Linking.openURL(co.url);
      return;
    }
    setBusy(false);
    router.replace({ pathname: "/booking/[id]", params: { id: r.appointment_id! } });
  }

  const chip = (label: string, active: boolean, onPress: () => void, key = label) => (
    <Pressable key={key} onPress={onPress} style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderWidth: 1, borderColor: active ? c.ink : c.line, backgroundColor: active ? c.ink : c.paper, marginRight: 8, marginBottom: 8 }}>
      <Text style={{ color: active ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text></Pressable>);
  const h = (t: string) => <Text style={{ marginTop: 22, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>{t}</Text>;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Book" }} />
      <Eyebrow>{b.name}</Eyebrow>
      <Display size={30}>Book instantly</Display>
      {!!againParam && <Notice>{serviceParam && !b.services.some((x) => x.id === serviceParam) ? "That service isn't offered online any more. Pick a current one below; your earlier preferences are kept as a starting point." : "Booking again: your earlier preferences are filled in and you can change them. Prices, professionals and times shown are current. Choose a new time."}</Notice>}
      {paused && <Notice kind="error">This business has paused online bookings for now.</Notice>}

      {h("1 · SERVICE")}
      {b.services.map((s) => (
        <Pressable key={s.id} onPress={() => { setService(s); setStaffId(null); }} style={{ padding: 14, borderWidth: 1, borderColor: service?.id === s.id ? c.ink : c.line, backgroundColor: c.paper, marginBottom: 8, flexDirection: "row", justifyContent: "space-between" }}>
          <View style={{ flex: 1 }}><Text>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{s.duration_minutes} min</Text></View><Text>{formatPHP(s.price_minor)}</Text>
        </Pressable>))}

      {service && eligible.length > 0 && <>
        {h("2 · PROFESSIONAL")}
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {chip("Any available", staffId === null, () => setStaffId(null), "any")}
          {eligible.map((m) => chip(m.display_name, staffId === m.id, () => setStaffId(m.id), m.id))}
        </View>
      </>}

      {service && <>
        {h(`${eligible.length > 0 ? "3" : "2"} · DATE (PHILIPPINE TIME)`)}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {Array.from({ length: Math.min(settings.data?.max_advance_days ?? 30, 30) + 1 }, (_, i) => manilaDate(i)).map((d) => chip(formatManilaDay(d), date === d, () => { picked.current = true; setHint(undefined); setDate(d); }, d))}
        </ScrollView>
        {h(`${eligible.length > 0 ? "4" : "3"} · TIME`)}
        {hint && <Notice>{hint}</Notice>}
        {!slots ? <ActivityIndicator /> : times.length === 0 ? <Notice>No times available on this day. Try another date.</Notice> :
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{times.map((t) => chip(hm(t.slot_start), slot?.slot_start === t.slot_start, () => setSlot(t), t.slot_start))}</View>}
      </>}

      {service && slot && <>
        {h("REVIEW")}
        <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14 }}>
          <Text>{service.name} · {service.duration_minutes} min</Text>
          <Text style={{ color: c.stone, marginTop: 4 }}>{formatManilaDay(date)}, {hm(slot.slot_start)}{staffId ? ` · ${eligible.find((m) => m.id === staffId)?.display_name}` : ""}</Text>
          <View style={{ height: 1, backgroundColor: c.line, marginVertical: 10 }} />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ color: c.stone }}>Price</Text><Text>{formatPHP(price)}</Text></View>
          {deposit > 0 && <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}><Text style={{ color: c.stone }}>{deposit >= price ? "Pay now" : "Deposit now"}</Text><Text>{formatPHP(deposit)}</Text></View>}
          {deposit > 0 && deposit < price && <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}><Text style={{ color: c.stone }}>Pay at the business</Text><Text>{formatPHP(price - deposit)}</Text></View>}
        </View>
        {h("PREFERENCES (OPTIONAL)")}
        {attachedPost.data && postId && (
          <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 8, marginBottom: 8 }}>
            <Image source={{ uri: attachedPost.data.image_url }} style={{ width: 56, height: 72, backgroundColor: c.sand }} />
            <Text style={{ flex: 1, marginHorizontal: 10 }} numberOfLines={2}>{attachedPost.data.title ?? "Inspiration post"}</Text>
            <Pressable onPress={() => setPostId(null)} accessibilityLabel="Remove this look"><Text style={{ color: c.stone, padding: 8 }}>Remove</Text></Pressable>
          </View>)}
        {prefOpen ? (
          <View>
            <PreferencesForm businessId={b.id} businessName={b.name} category={category} draft={draft} onChange={setDraft} />
            <Pressable onPress={() => { setPrefOpen(false); }} accessibilityRole="button"><Text style={{ marginTop: 12, color: c.stone, textDecorationLine: "underline" }}>Hide (your choices are kept)</Text></Pressable>
          </View>) : (
          <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontSize: 16, color: c.ink }}>Your Appointment Preferences</Text>
            <Text style={{ color: c.stone, marginTop: 4, fontSize: 13, lineHeight: 19 }}>Let your professional know what you have in mind before your appointment. You can skip this.{draftHasContent(draft) ? " Your choices are saved." : ""}</Text>
            <Pressable onPress={() => setPrefOpen(true)} accessibilityRole="button" style={{ marginTop: 10 }}><Text style={{ textDecorationLine: "underline", color: c.ink }}>{draftHasContent(draft) ? "Review preferences" : "Add preferences"}</Text></Pressable>
          </View>)}
        <TextInput value={notes} onChangeText={setNotes} placeholder="Notes for the business (optional)" placeholderTextColor="#9a928a" multiline
          style={{ minHeight: 64, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 12, marginTop: 10, textAlignVertical: "top" }} />
        {settings.data && <Text style={{ fontSize: 12, color: c.stone, marginTop: 8, lineHeight: 18 }}>
          {settings.data.allow_customer_cancellation ? `Free cancellation up to ${settings.data.cancellation_window_hours}h before${deposit > 0 ? ` (deposit ${settings.data.early_cancel_refund === "full" ? "refunded" : "non-refundable"}; after that ${settings.data.late_cancel_refund === "full" ? "refunded" : "forfeited"})` : ""}.` : "Cancellation: contact the business."}
          {settings.data.allow_customer_reschedule ? ` Reschedule up to ${settings.data.reschedule_window_hours}h before.` : ""}
        </Text>}
      </>}

      {error && <Notice kind="error">{error}</Notice>}
      {alts.length > 0 && <>
        <Text style={{ fontSize: 13, marginTop: 4, marginBottom: 8 }}>Nearest available times:</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{alts.map((a) => chip(`${formatManilaDay(manilaDateOf(a.slot_start))} ${hm(a.slot_start)}`, false, () => { picked.current = true; setDate(manilaDateOf(a.slot_start)); setSlot(a); setError(undefined); setAlts([]); }, a.slot_start + (a.staff_id ?? "")))}</View>
      </>}

      {(postId || privateCount > 0) && (
        <Text style={{ fontSize: 12, color: c.stone, lineHeight: 18, marginTop: 10 }}>Your professional will look at this reference before your appointment. If it needs a different service or more time, they&apos;ll contact you. Your booked service, price and time don&apos;t change automatically.</Text>)}
      {privateCount > 0 && b && (
        <Pressable onPress={() => setShareOk((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: shareOk }} style={{ flexDirection: "row", gap: 10, marginTop: 12, padding: 12, borderWidth: 1, borderColor: shareOk ? c.sage : c.line, backgroundColor: c.paper, borderRadius: 12 }}>
          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.sage, backgroundColor: shareOk ? c.sage : "transparent", alignItems: "center", justifyContent: "center" }}>{shareOk && <Text style={{ color: c.ivory, fontSize: 13 }}>✓</Text>}</View>
          <Text style={{ flex: 1, color: c.ink, fontSize: 13, lineHeight: 19 }}>I agree to share {privateCount === 1 ? "this private image" : `these ${privateCount} private images`} with {b.name} for this appointment. Only {b.name} and the professional assigned to me can see {privateCount === 1 ? "it" : "them"}, and I can remove {privateCount === 1 ? "it" : "them"} later. AI-generated designs are concepts, not a professional&apos;s work.</Text>
        </Pressable>)}
      <View style={{ height: 14 }} />
      <Button title={busy ? "Booking…" : deposit > 0 ? `Pay ${formatPHP(deposit)} & book` : "Confirm booking"} onPress={confirm} disabled={busy || !service || !slot || !!paused || (privateCount > 0 && !shareOk)} />
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>{deposit > 0 ? "Your time is held for a few minutes while you pay. The booking is confirmed only after your payment is verified." : "No approval needed — your appointment is confirmed instantly."}</Text>
    </ScrollView>
  );
}

function manilaDateOf(iso: string) { const d = new Date(new Date(iso).getTime() + 8 * 3600000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; }
