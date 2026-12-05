import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";
import type { Usage } from "../lib/studio";
import { c, serif } from "../theme";

export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}
      style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: on ? c.ink : c.line, backgroundColor: on ? c.ink : c.paper }}>
      <Text style={{ color: on ? c.ivory : c.ink, fontSize: 13 }}>{label}</Text>
    </Pressable>);
}
export function ChipRow({ children }: { children: React.ReactNode }) { return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>; }
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={{ fontSize: 11, letterSpacing: 2.2, color: c.stone }}>{label.toUpperCase()}</Text>
      {!!hint && <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{hint}</Text>}
      <View style={{ marginTop: 8 }}>{children}</View>
    </View>);
}
/** Every generated image is labelled; it is a concept, never a business's real work. */
export function AiBadge({ light }: { light?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: light ? "rgba(255,255,255,0.92)" : c.sand, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" }}>
      <Ionicons name="sparkles" size={11} color={c.clay} /><Text style={{ fontSize: 10, letterSpacing: 1, color: c.clay }}>AI-GENERATED</Text>
    </View>);
}
export function UsageMeter({ usage }: { usage: Usage }) {
  const left = Math.max(usage.monthly_limit - usage.monthly_used, 0), pct = usage.monthly_limit ? Math.min(usage.monthly_used / usage.monthly_limit, 1) : 1;
  const resets = new Date(usage.resets_at).toLocaleDateString("en-PH", { month: "long", day: "numeric" });
  return (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: c.ink, fontSize: 14 }}>{left} of {usage.monthly_limit} designs left this month</Text>
        <Text style={{ color: c.stone, fontSize: 12 }}>Resets {resets}</Text>
      </View>
      <View style={{ height: 4, backgroundColor: c.line, borderRadius: 2, marginTop: 8 }}><View style={{ height: 4, width: `${pct * 100}%`, backgroundColor: left === 0 ? c.danger : c.clay, borderRadius: 2 }} /></View>
      <Text style={{ color: c.stone, fontSize: 12, marginTop: 6 }}>Only designs that finish count. Failed or cancelled attempts are free.</Text>
    </View>);
}
export const Heading = ({ children, size = 26 }: { children: React.ReactNode; size?: number }) => <Text style={{ fontFamily: serif, fontSize: size, color: c.ink }}>{children}</Text>;
