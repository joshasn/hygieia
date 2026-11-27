import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { Button, Display, Input, Notice } from "../src/components/ui";
import { supabase } from "../src/lib/supabase";
import { c } from "../src/theme";

/**
 * Sends Supabase's reset email. The link opens the HYGIEIA website's "Choose a new password" page (/reset-password).
 * The website must be reachable from wherever the email is opened (EXPO_PUBLIC_SITE_URL), and that URL must be allowed in
 * Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export default function ForgotPassword() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true);
    const site = (process.env.EXPO_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${site}/reset-password` });
    setBusy(false);
    setSent(true);                       // same answer whether or not the email exists (no account enumeration)
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Reset password" }} />
      <Display size={30}>Reset your password</Display>
      <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 21 }}>Enter your account email. We&apos;ll email you a link that opens a page where you choose a new password.</Text>
      {sent && <Notice>If an account exists for that email, a reset link is on its way. Check your inbox and spam folder, then open the link.</Notice>}
      <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
      <Button title={busy ? "Sending…" : sent ? "Send again" : "Send reset link"} onPress={send} disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())} />
      <Text onPress={() => router.back()} style={{ marginTop: 20, color: c.ink, textDecorationLine: "underline" }}>Back to sign in</Text>
    </ScrollView>
  );
}
