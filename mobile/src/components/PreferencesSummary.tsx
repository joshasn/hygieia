import { useState } from "react";
import { Text, View } from "react-native";
import { formatManilaDateTime } from "../config/locale";
import { EXPECTATION_LABEL, defFor, markReviewed, fetchPreferences } from "../lib/preferences";
import { useAsync } from "../lib/hooks";
import { c } from "../theme";
import { BookingReferences } from "./BookingReferences";
import { Button } from "./ui";

const label = { fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 6 } as const;

/**
 * Read-only preferences for one appointment.
 * audience "customer": their own, with an edit link. audience "team": what the business sees, with "Mark as reviewed".
 * The database decides who can read; this only renders what it returns.
 */
export function PreferencesSummary({ appointmentId, audience, startsAt, onEdit, canReview, refreshKey }: {
  appointmentId: string; audience: "customer" | "team"; startsAt?: string; onEdit?: () => void; canReview?: boolean; refreshKey?: number;
}) {
  const q = useAsync(() => fetchPreferences(appointmentId), [appointmentId, refreshKey]);
  const [err, setErr] = useState<string | null>(null);
  const p = q.data;
  const team = audience === "team";
  if (q.loading && !p) return null;

  if (!p) {
    // Customers can still add preferences; the business simply sees nothing.
    return team ? <BookingReferences appointmentId={appointmentId} /> : (
      <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 14, padding: 14, marginTop: 12 }}>
        <Text style={label}>YOUR APPOINTMENT PREFERENCES</Text>
        <Text style={{ color: c.stone, fontSize: 13, lineHeight: 19 }}>Let your professional know what you have in mind before your appointment.</Text>
        {onEdit && <View style={{ marginTop: 10 }}><Button title="Add preferences" variant="secondary" onPress={onEdit} /></View>}
        <BookingReferences appointmentId={appointmentId} mine />
      </View>);
  }

  const def = defFor(p.category);
  const rows = Object.entries(p.options ?? {}).map(([k, v]) => [def.fields.find((f) => f.key === k)?.label ?? k, Array.isArray(v) ? v.join(", ") : v] as const).filter(([, v]) => !!v);
  const reviewed = !!p.reviewed_at;
  const toggle = async () => { setErr(null); const r = await markReviewed(appointmentId, !reviewed); if (!r.ok) setErr(r.error ?? "Couldn't update."); else q.reload(); };

  return (
    <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, borderRadius: 14, padding: 14, marginTop: 12 }}>
      <Text style={label}>{team ? "APPOINTMENT PREFERENCES" : "YOUR APPOINTMENT PREFERENCES"}</Text>
      {team && !!startsAt && <Text style={{ color: c.stone, fontSize: 13, marginBottom: 8 }}>Appointment: {formatManilaDateTime(startsAt)}</Text>}
      {p.styles.length > 0 && <Row k="Style" v={p.styles.join(", ")} />}
      {rows.map(([k, v]) => <Row key={k} k={k} v={v} />)}
      {!!p.expectation && <Row k="Expectation" v={EXPECTATION_LABEL[p.expectation] ?? p.expectation} />}
      {!!p.notes && <Row k="Notes" v={p.notes} />}
      <BookingReferences appointmentId={appointmentId} mine={!team} />
      {team ? (
        <View style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 12, color: c.stone, marginBottom: 8 }}>{reviewed ? `Reviewed${p.reviewed_by_name ? ` by ${p.reviewed_by_name}` : ""}` : "Not reviewed yet"}</Text>
          {canReview && <Button title={reviewed ? "Mark as not reviewed" : "Mark as reviewed"} variant="secondary" onPress={toggle} />}
          {!!err && <Text accessibilityRole="alert" style={{ color: c.danger, fontSize: 13, marginTop: 6 }}>{err}</Text>}
        </View>) : (
        onEdit && <View style={{ marginTop: 12 }}><Button title="Edit preferences" variant="secondary" onPress={onEdit} /></View>)}
    </View>);
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ flexDirection: "row", paddingVertical: 6, borderBottomWidth: 1, borderColor: c.line }}>
      <Text style={{ width: 96, color: c.stone, fontSize: 13 }}>{k}</Text>
      <Text style={{ flex: 1, color: c.ink, fontSize: 14, lineHeight: 20 }} selectable>{v}</Text>
    </View>);
}
