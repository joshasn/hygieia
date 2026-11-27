import { LinearGradientFallback } from "./Placeholder";
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from "react-native";
import { c, serif } from "../theme";

export { LinearGradientFallback as Photo };

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <Text style={s.eyebrow}>{String(children).toUpperCase()}</Text>;
}
export function Display({ children, size = 34 }: { children: React.ReactNode; size?: number }) {
  return <Text style={{ fontFamily: serif, fontSize: size, lineHeight: size * 1.1, color: c.ink, letterSpacing: -0.5 }}>{children}</Text>;
}
export function Button({ title, onPress, variant = "primary", disabled }: { title: string; onPress?: () => void; variant?: "primary" | "secondary"; disabled?: boolean }) {
  const primary = variant === "primary";
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={({ pressed }) => [s.btn, primary ? { backgroundColor: c.ink } : { borderWidth: 1, borderColor: c.ink }, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={{ color: primary ? c.ivory : c.ink, fontSize: 15, letterSpacing: 0.3 }}>{title}</Text>
    </Pressable>
  );
}
export function Input(props: TextInputProps & { label: string }) {
  const { label, ...rest } = props;
  return (
    <View style={{ marginBottom: 16 }}>
      <Eyebrow>{label}</Eyebrow>
      <TextInput placeholderTextColor="#9a928a" autoCapitalize="none" {...rest} style={s.input} />
    </View>
  );
}
export function Notice({ children, kind = "info" }: { children: React.ReactNode; kind?: "info" | "error" }) {
  return <Text style={[s.notice, kind === "error" && { color: c.danger, borderColor: c.danger }]}>{children}</Text>;
}
const s = StyleSheet.create({
  eyebrow: { fontSize: 11, letterSpacing: 2.2, color: c.stone, marginBottom: 8 },
  btn: { height: 50, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  input: { height: 50, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingHorizontal: 14, fontSize: 15, color: c.ink },
  notice: { fontSize: 12, color: c.stone, borderWidth: 1, borderColor: c.line, backgroundColor: c.sand, padding: 12, marginVertical: 12, lineHeight: 17 },
});
