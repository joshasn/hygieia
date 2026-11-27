import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, Display, Input, Notice } from "../src/components/ui";
import { supabase, supabaseConfigured } from "../src/lib/supabase";
import { c } from "../src/theme";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true); setError(undefined);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(error.message === "Email not confirmed" ? "Please verify your email first — check your inbox." : "Incorrect email or password.");
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
      <Display size={32}>Welcome back</Display>
      <Text style={{ color: c.stone, marginVertical: 12 }}>Sign in to book, or to open your business workspace.</Text>
      {!supabaseConfigured && <Notice kind="error">Supabase is not configured. Set mobile/.env.</Notice>}
      <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
      {error && <Notice kind="error">{error}</Notice>}
      <Button title={busy ? "Please wait…" : "Sign in"} onPress={submit} disabled={busy || !email || !password} />
      <Link href="/forgot-password" style={{ marginTop: 20, color: c.ink, textDecorationLine: "underline" }}>Forgot password?</Link>
      <Link href="/register" style={{ marginTop: 14, color: c.ink, textDecorationLine: "underline" }}>Create an account</Link>
    </ScrollView>
  );
}
