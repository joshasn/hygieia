import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Text } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { acceptInvitation, fetchMyInvitations } from "../../src/lib/data";
import { useAuth } from "../../src/lib/auth";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

/** Opened from an invitation link (hygieia://invite/<id>) or from Account → Invitations. */
export default function Invite() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const q = useAsync(() => (session ? fetchMyInvitations() : Promise.resolve([])), [session?.user.id]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  if (authLoading || (q.loading && !q.data)) return <ActivityIndicator style={{ marginTop: 80 }} />;
  const inv = (q.data ?? []).find((i) => i.id === String(id));

  if (!session) return (
    <ScrollView contentContainerStyle={{ padding: 24 }}><Stack.Screen options={{ title: "Invitation" }} />
      <Display size={30}>Sign in to accept</Display>
      <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 21 }}>Use your own HYGIEIA account with the email address that received the invitation. Create one if you don&apos;t have it yet.</Text>
      <Button title="Sign in" onPress={() => router.push("/login")} /><Text />
      <Button title="Create account" variant="secondary" onPress={() => router.push("/register")} /></ScrollView>);

  async function accept() {
    setBusy(true); setError(undefined);
    const r = await acceptInvitation(String(id));
    setBusy(false);
    if (r.error) setError(r.error.message.replace(/^.*?:\s*/, "")); else router.replace({ pathname: "/w/[id]", params: { id: r.data as string } });
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 24 }}>
      <Stack.Screen options={{ title: "Invitation" }} />
      {!inv ? <><Display size={28}>Invitation not found</Display><Notice>It may have expired, been withdrawn, or was sent to a different email address than the one you&apos;re signed in with.</Notice></> : <>
        <Eyebrow>You&apos;re invited</Eyebrow>
        <Display size={32}>{inv.business_name}</Display>
        <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 21 }}>Join as {inv.role === "manager" ? "a manager" : "a staff member"}. You keep your own account — your personal bookings stay private and separate.</Text>
        {error && <Notice kind="error">{error}</Notice>}
        <Button title={busy ? "Joining…" : "Accept invitation"} onPress={accept} disabled={busy} />
      </>}
    </ScrollView>
  );
}
