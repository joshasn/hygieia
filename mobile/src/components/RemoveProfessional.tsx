import { useState } from "react";
import { Alert, View } from "react-native";
import { Chips } from "./forms";
import { Button, Notice } from "./ui";
import { fetchStaff, removeProfessional } from "../lib/data";
import { useAsync } from "../lib/hooks";

/**
 * "Remove" for a bookable professional. Past appointments and records are kept; if they have upcoming
 * bookings the owner/manager must choose a colleague to take them over before removal goes through.
 */
export function RemoveProfessional({ staffId, name, businessId, onDone }: { staffId: string; name: string; businessId: string; onDone: () => void }) {
  const [needsReassign, setNeedsReassign] = useState(false);
  const [target, setTarget] = useState<string>();
  const [busy, setBusy] = useState(false);
  const colleagues = useAsync(() => (needsReassign ? fetchStaff(businessId) : Promise.resolve([])), [needsReassign]);

  async function run(reassignTo?: string) {
    setBusy(true);
    const r = await removeProfessional(staffId, reassignTo ?? null);
    setBusy(false);
    if (r.error) {
      if (/upcoming appointments/i.test(r.error.message)) return setNeedsReassign(true);
      return Alert.alert("Couldn't remove", r.error.message.replace(/^.*?:\s*/, ""));
    }
    setNeedsReassign(false);
    onDone();
  }
  const confirm = () => Alert.alert(`Remove ${name}?`, "They'll no longer be bookable or appear in your team. Past appointments and records are kept.", [
    { text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => run() }]);

  return (
    <View style={{ marginTop: 8 }}>
      <Button title={busy ? "Removing…" : "Remove from team"} variant="secondary" onPress={confirm} disabled={busy} />
      {needsReassign && <View style={{ marginTop: 10 }}>
        <Notice kind="error">{name} has upcoming appointments. Choose a colleague to take them over.</Notice>
        <Chips options={(colleagues.data ?? []).filter((m) => m.id !== staffId).map((m) => ({ value: m.id, label: m.display_name }))} value={target} onChange={setTarget} />
        {target && <Button title="Reassign and remove" onPress={() => run(target)} disabled={busy} />}
      </View>}
    </View>
  );
}
