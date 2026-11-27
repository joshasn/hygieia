import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, Display, Input, Notice } from "../src/components/ui";
import { normalizePHMobile } from "../src/config/locale";
import { supabase } from "../src/lib/supabase";
import { c } from "../src/theme";

export default function Register() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", confirm: "" });
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  async function submit() {
    setError(undefined);
    if (f.password.length < 8) return setError("Password must be at least 8 characters.");
    if (f.password !== f.confirm) return setError("Passwords do not match.");
    const phone = f.phone.trim() ? normalizePHMobile(f.phone) : null;
    if (f.phone.trim() && !phone) return setError("Enter a valid Philippine mobile number (e.g. 0917 123 4567).");
    setBusy(true);
    const { error } = await supabase.auth.signUp({ email: f.email.trim(), password: f.password, options: { data: { full_name: f.name.trim(), phone } } });
    setBusy(false);
    if (error) setError(error.message); else setSent(true);
  }

  if (sent) return (
    <ScrollView contentContainerStyle={{ padding: 24 }}>
      <Display size={32}>Check your inbox</Display>
      <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 21 }}>We sent a verification link to {f.email}. Open it, then come back and sign in.</Text>
      <Button title="Go to sign in" onPress={() => router.replace("/login")} />
    </ScrollView>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
      <Display size={32}>Create your account</Display>
      <Text style={{ color: c.stone, marginVertical: 12 }}>One account for booking and for running your business.</Text>
      <Input label="Full name" value={f.name} onChangeText={set("name")} autoCapitalize="words" />
      <Input label="Email" value={f.email} onChangeText={set("email")} keyboardType="email-address" />
      <Input label="Mobile (optional)" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" placeholder="0917 123 4567" />
      <Input label="Password" value={f.password} onChangeText={set("password")} secureTextEntry />
      <Input label="Confirm password" value={f.confirm} onChangeText={set("confirm")} secureTextEntry />
      {error && <Notice kind="error">{error}</Notice>}
      <Button title={busy ? "Please wait…" : "Create account"} onPress={submit} disabled={busy} />
      <Link href="/login" style={{ marginTop: 20, color: c.ink, textDecorationLine: "underline" }}>I already have an account</Link>
    </ScrollView>
  );
}
