import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, Display, Input, Notice } from "../../src/components/ui";
import { createWorkspace } from "../../src/lib/data";
import { useAuth } from "../../src/lib/auth";
import { c } from "../../src/theme";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export default function NewWorkspace() {
  const router = useRouter();
  const { session } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!session) return router.push("/login");
    const s = slug || slugify(name);
    if (name.trim().length < 2) return setError("Enter your business name.");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)) return setError("Address can only use lowercase letters, numbers and hyphens.");
    setBusy(true); setError(undefined);
    const r = await createWorkspace(name.trim(), s);
    setBusy(false);
    if ("error" in r) setError(r.error); else router.replace({ pathname: "/workspace/[id]", params: { id: r.id } });
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "New workspace" }} />
      <Display size={30}>Create your business workspace</Display>
      <Text style={{ color: c.stone, marginVertical: 12 }}>You&apos;ll be the owner and start on the Free plan.</Text>
      <Input label="Business name" value={name} onChangeText={(v) => { setName(v); if (!slug) setSlug(""); }} autoCapitalize="words" />
      <Input label="Address (unique)" value={slug || slugify(name)} onChangeText={(v) => setSlug(slugify(v))} />
      {error && <Notice kind="error">{error}</Notice>}
      <Button title={busy ? "Creating…" : "Create workspace"} onPress={submit} disabled={busy} />
    </ScrollView>
  );
}
