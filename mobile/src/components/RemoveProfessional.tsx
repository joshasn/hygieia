import { useRouter } from "expo-router";
import { Button } from "./ui";

/** Starts the guided removal flow (review appointments → reassign / cancel / keep → confirm). */
export function RemoveProfessional({ staffId, businessId }: { staffId: string; name?: string; businessId: string; onDone?: () => void }) {
  const router = useRouter();
  return <Button title="Remove from team…" variant="secondary" onPress={() => router.push({ pathname: "/staff-remove/[id]", params: { id: businessId, staff: staffId } })} />;
}
