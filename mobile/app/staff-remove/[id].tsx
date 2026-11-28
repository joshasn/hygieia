import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { Chips, Label } from "../../src/components/forms";
import { Button, Display, Eyebrow, Notice } from "../../src/components/biz";
import { formatManilaDateTime, formatPHP } from "../../src/config/locale";
import { fetchRemovalPreview, parsePlanFailure, removeStaffMember, resolveStaffAppointments, type PlanItem, type RemovalItem } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { WorkspaceProvider, useWorkspace } from "../../src/lib/workspace-context";
import { c } from "../../src/theme";

type Decision = { action: "reassign" | "cancel" | "keep"; to?: string };
type Strategy = "reassign" | "cancel" | "keep";

function Flow({ staffId, resolveMode }: { staffId: string; resolveMode: boolean }) {
  const { ws } = useWorkspace();
  const router = useRouter();
  const bid = ws.business_id;
  const isOwner = ws.role === "owner";
  const q = useAsync(() => fetchRemovalPreview(bid, staffId), [bid, staffId]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<Strategy>(resolveMode ? "keep" : "reassign");
  const [reason, setReason] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ reference: string; why: string }[]>();
  const [msg, setMsg] = useState<string>();

  const pv = q.data?.preview;
  const items: RemovalItem[] = useMemo(() => (pv?.upcoming ?? []).filter((i) => !i.in_progress), [pv]);
  const inProgress = (pv?.upcoming ?? []).filter((i) => i.in_progress);
  // colleagues who can take ALL of the selected appointments
  const common = useMemo(() => {
    const sel = items.filter((i) => selected.includes(i.appointment_id));
    if (sel.length === 0) return [];
    return sel[0].candidates.filter((cnd) => sel.every((i) => i.candidates.some((x) => x.staff_id === cnd.staff_id)));
  }, [items, selected]);

  if (q.loading && !q.data) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!pv) return <View style={{ padding: 24 }}><Text>{q.data?.error ?? "Couldn't load this professional."}</Text></View>;

  const dec = (id: string): Decision | undefined => decisions[id];
  const set = (ids: string[], d: Decision | null) => setDecisions((cur) => { const n = { ...cur }; ids.forEach((i) => { if (d) n[i] = d; else delete n[i]; }); return n; });
  const when = (iso: string) => formatManilaDateTime(iso);

  // spread bulk reassignments across the eligible colleagues (least loaded first)
  function autoReassign(only?: string[]) {
    const load: Record<string, number> = {};
    Object.values(decisions).forEach((d) => { if (d.action === "reassign" && d.to) load[d.to] = (load[d.to] ?? 0) + 1; });
    const next = { ...decisions };
    for (const it of items) {
      if (only && !only.includes(it.appointment_id)) continue;
      if (it.candidates.length === 0) continue;
      const best = [...it.candidates].sort((a, b) => (load[a.staff_id] ?? 0) - (load[b.staff_id] ?? 0))[0];
      next[it.appointment_id] = { action: "reassign", to: best.staff_id }; load[best.staff_id] = (load[best.staff_id] ?? 0) + 1;
    }
    setDecisions(next);
  }
  function pickStrategy(s: Strategy) {
    setStrategy(s); setErrors(undefined);
    if (s === "reassign") autoReassign();
    if (s === "cancel") set(items.map((i) => i.appointment_id), { action: "cancel" });
    if (s === "keep") set(items.map((i) => i.appointment_id), null);
  }

  const chosen = items.map((i) => ({ i, d: dec(i.appointment_id) }));
  const nRe = chosen.filter((x) => x.d?.action === "reassign" && x.d.to).length;
  const nCa = chosen.filter((x) => x.d?.action === "cancel").length;
  const nUndecided = items.length - nRe - nCa;
  const finalMode = !resolveMode && strategy !== "keep";
  const canSubmit = resolveMode ? nRe + nCa > 0 : finalMode ? nUndecided === 0 : true;
  const plan: PlanItem[] = [];
  chosen.forEach(({ i, d }) => {
    if (d?.action === "reassign" && d.to) plan.push({ appointment_id: i.appointment_id, action: "reassign", to_staff: d.to });
    else if (d?.action === "cancel") plan.push({ appointment_id: i.appointment_id, action: "cancel" });
  });
  const cancelList = chosen.filter((x) => x.d?.action === "cancel").map((x) => `• ${x.i.customer ?? "Customer"} — ${when(x.i.starts_at)}${x.i.paid_minor > 0 ? ` (deposit ${formatPHP(x.i.paid_minor)} refunded)` : ""}`).join("\n");

  async function submit() {
    setErrors(undefined); setMsg(undefined);
    if (nCa > 0 && !understood) return setMsg("Please confirm that customers will be notified and deposits refunded.");
    const go = async () => {
      setBusy(true);
      const r = resolveMode ? await resolveStaffAppointments(bid, staffId, plan, reason) : await removeStaffMember(bid, staffId, finalMode ? "finalize" : "deactivate_keep", plan, reason);
      setBusy(false);
      if (r.error) {
        const fails = parsePlanFailure(r.error.message);
        if (fails) { setErrors(fails); q.reload(); return; }
        return setMsg(r.error.message.replace(/^.*?:\s*/, "").replace(/^UNRESOLVED:/, ""));
      }
      const out = r.data as { reassigned: number; cancelled: number; left_for_later: number };
      Alert.alert(resolveMode ? "Done" : `${pv!.staff.name} removed`, `${out.reassigned} reassigned · ${out.cancelled} cancelled${out.left_for_later ? ` · ${out.left_for_later} still need attention` : ""}. Customers and staff were notified.`);
      router.back();
    };
    const lines = [`${nRe} appointment(s) will be reassigned.`, nCa ? `${nCa} will be CANCELLED and the customers notified:\n${cancelList}` : "", !resolveMode ? "Their access to this business is revoked immediately. Past appointments and records are kept." : ""].filter(Boolean).join("\n\n");
    Alert.alert(resolveMode ? "Apply these decisions?" : `Remove ${pv!.staff.name}?`, lines, [{ text: "Go back", style: "cancel" }, { text: resolveMode ? "Apply" : "Confirm removal", style: nCa ? "destructive" : "default", onPress: go }]);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: resolveMode ? "Resolve appointments" : "Remove staff member" }} />
      <Eyebrow>{resolveMode ? "Needs attention" : "Staff management"}</Eyebrow>
      <Display size={30}>{resolveMode ? `${pv.staff.name}'s appointments` : `Removing ${pv.staff.name}`}</Display>

      <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginTop: 14 }}>
        {([["Assigned services", pv.services_all ? "All services" : pv.services.join(", ") || "—"], ["Upcoming appointments", String(pv.counts.upcoming)], ["Next appointment", pv.next_appointment ? when(pv.next_appointment) : "None"],
           ["Pending time-off requests", String(pv.pending_time_off)], ["Open change requests", String(pv.open_change_requests)], ["Pending invitation", pv.pending_invitations ? "Yes (will be withdrawn)" : "No"]] as [string, string][]).map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 1, borderColor: c.line }}><Text style={{ color: c.stone }}>{k}</Text><Text style={{ flex: 1, textAlign: "right" }}>{v}</Text></View>))}
      </View>

      {pv.counts.upcoming > 0 && <Notice kind="error">This staff member has upcoming appointments. Choose how you want to handle these appointments before removing their access.</Notice>}
      {pv.counts.upcoming > 0 && <Text style={{ marginVertical: 8, lineHeight: 21 }}>{pv.counts.upcoming} upcoming · {pv.counts.reassignable} can be reassigned · {pv.counts.needs_attention} require cancellation or manual intervention{pv.counts.in_progress ? ` · ${pv.counts.in_progress} in progress` : ""}</Text>}
      {pv.other_active_staff === 0 && pv.counts.upcoming > 0 && <Notice>There is no other professional to take these appointments. You can cancel them, or keep them temporarily (owner only).</Notice>}

      {!resolveMode && pv.counts.upcoming > 0 && <>
        <Label>How do you want to handle them?</Label>
        <Chips options={[{ value: "reassign", label: "A · Reassign" }, { value: "cancel", label: "B · Cancel" }, ...(isOwner ? [{ value: "keep", label: "C · Keep for now" }] : [])]} value={strategy} onChange={(v) => pickStrategy(v as Strategy)} />
        <Text style={{ fontSize: 12, color: c.stone, marginBottom: 8, lineHeight: 18 }}>
          {strategy === "reassign" ? "Moves appointments to qualified, free colleagues (same date and time). Anything that can't move needs a decision below." : strategy === "cancel" ? "Cancels every upcoming appointment. Customers are notified and paid deposits are refunded in full." : "Their access ends now and they're no longer bookable, but unresolved appointments stay assigned and visible to managers until you reassign or cancel them."}</Text>
      </>}

      {items.length > 0 && <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 8 }}>
          <Button title={selected.length === items.length ? "Clear selection" : "Select all"} variant="secondary" onPress={() => setSelected(selected.length === items.length ? [] : items.map((i) => i.appointment_id))} />
          <Button title="Auto-reassign all possible" variant="secondary" onPress={() => autoReassign()} />
        </View>
        {selected.length > 0 && <View style={{ borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, padding: 12, marginBottom: 10 }}>
          <Text style={{ marginBottom: 8 }}>{selected.length} selected</Text>
          {common.length > 0 ? <><Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 }}>REASSIGN ALL SELECTED TO</Text>
            <Chips options={common.map((x) => ({ value: x.staff_id, label: x.name }))} value={null} onChange={(v) => { set(selected, { action: "reassign", to: v }); setSelected([]); }} /></> : <Text style={{ fontSize: 12, color: c.stone, marginBottom: 8 }}>No single colleague can take all of the selected appointments.</Text>}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Button title="Cancel selected" variant="secondary" onPress={() => { set(selected, { action: "cancel" }); setSelected([]); }} />
            <Button title="Clear decisions" variant="secondary" onPress={() => { set(selected, null); setSelected([]); }} />
          </View>
        </View>}
      </>}

      {items.map((it) => {
        const d = dec(it.appointment_id);
        return (
          <View key={it.appointment_id} style={{ borderWidth: 1, borderColor: d ? c.ink : c.line, backgroundColor: c.paper, padding: 12, marginBottom: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Switch value={selected.includes(it.appointment_id)} onValueChange={(v) => setSelected(v ? [...selected, it.appointment_id] : selected.filter((x) => x !== it.appointment_id))} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ fontSize: 15 }}>{when(it.starts_at)}</Text>
                <Text style={{ color: c.stone, fontSize: 13 }}>{it.service} · {it.customer ?? "Customer"}</Text>
                <Text style={{ fontSize: 12, color: it.status === "pending_payment" ? c.clay : c.stone }}>{it.status === "pending_payment" ? "Awaiting payment" : "Confirmed"}{it.paid_minor > 0 ? ` · deposit paid ${formatPHP(it.paid_minor)}` : ""} · {it.reference}</Text>
              </View>
            </View>
            <View style={{ marginTop: 8 }}>
              <Chips options={[{ value: "reassign", label: "Reassign" }, { value: "cancel", label: "Cancel" }, ...(strategy === "keep" || resolveMode ? [{ value: "keep", label: "Keep for now" }] : [])]}
                value={d?.action ?? null} onChange={(v) => { if (v === "keep") set([it.appointment_id], null); else if (v === "cancel") set([it.appointment_id], { action: "cancel" }); else if (it.candidates.length) set([it.appointment_id], { action: "reassign", to: d?.to ?? it.candidates[0].staff_id }); }} />
              {d?.action === "reassign" && <Chips options={it.candidates.map((x) => ({ value: x.staff_id, label: x.name }))} value={d.to} onChange={(v) => set([it.appointment_id], { action: "reassign", to: v })} />}
              {it.candidates.length === 0 && <Text style={{ fontSize: 12, color: c.danger }}>No qualified colleague is free at this time — cancel it{strategy === "keep" || resolveMode ? " or keep it for now" : ""}.</Text>}
            </View>
          </View>);
      })}

      {inProgress.map((it) => <Notice key={it.appointment_id}>In progress: {it.service} · {it.customer ?? "Customer"} ({it.reference}). It stays with {pv.staff.name} and can be finished normally; the removal completes afterwards.</Notice>)}

      {!resolveMode && <><Label>Reason (optional, recorded in the audit log)</Label>
        <TextInput value={reason} onChangeText={setReason} placeholder="e.g. Moved to another city" placeholderTextColor="#9a928a" style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, height: 46, paddingHorizontal: 12 }} /></>}

      {nCa > 0 && <View style={{ flexDirection: "row", alignItems: "center", marginTop: 14 }}><Switch value={understood} onValueChange={setUnderstood} /><Text style={{ flex: 1, marginLeft: 10, lineHeight: 19 }}>I understand {nCa} appointment(s) will be cancelled, customers notified, and paid deposits refunded.</Text></View>}

      <View style={{ marginTop: 16 }}>
        <Text style={{ color: c.stone, marginBottom: 8 }}>{nRe} to reassign · {nCa} to cancel{nUndecided > 0 ? ` · ${nUndecided} undecided` : ""}</Text>
        {msg && <Notice kind="error">{msg}</Notice>}
        {errors && <Notice kind="error">{"Nothing was changed. These couldn't be completed:\n" + errors.map((e) => `• ${e.reference}: ${e.why}`).join("\n") + "\n\nAdjust the decisions below and try again."}</Notice>}
        <Button title={busy ? "Working…" : resolveMode ? "Apply decisions" : finalMode ? `Remove ${pv.staff.name}` : "Deactivate and keep remaining appointments"} onPress={submit} disabled={busy || !canSubmit} />
        {!canSubmit && !resolveMode && <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>Decide every appointment to continue — or choose “C · Keep for now” (owner only).</Text>}
      </View>
    </ScrollView>
  );
}

export default function StaffRemove() {
  const { id, staff, mode } = useLocalSearchParams<{ id: string; staff: string; mode?: string }>();
  return <WorkspaceProvider businessId={String(id)}><Flow staffId={String(staff)} resolveMode={mode === "resolve"} /></WorkspaceProvider>;
}
