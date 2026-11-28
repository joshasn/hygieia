/**
 * HYGIEIA Business Workspace design kit.
 * Restrained, professional, light/neutral: 1px borders, 6px radius, no shadows, Lucide line icons (strokeWidth 1.75),
 * an 8px spacing scale and a small type scale. Business screens import from here; the customer UI keeps ui.tsx.
 * Button / Input / Notice / Eyebrow / Display keep the same props as ui.tsx so screens can switch by changing one import.
 */
import { ChevronRight, CircleHelp, Inbox, type LucideIcon } from "lucide-react-native";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputProps, View, useWindowDimensions } from "react-native";
import { c } from "../theme";

export const sp = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = 6;
export const ICON = { size: 18, stroke: 1.75 } as const;
export const tone = {
  success: { fg: "#2f6b45", bg: "#edf4ee", border: "#cfe0d2" },
  warning: { fg: "#8a5a10", bg: "#fbf3e2", border: "#efdcb0" },
  danger: { fg: "#9b3426", bg: "#f9eeeb", border: "#ecc9c2" },
  neutral: { fg: "#5f5852", bg: "#f2eee8", border: "#e4ddd3" },
  info: { fg: "#2b4a6b", bg: "#edf2f7", border: "#cddbe8" },
} as const;
export type Tone = keyof typeof tone;

/** Booking status → tone + label (shared by every business screen). */
export const BOOKING_TONE: Record<string, { tone: Tone; label: string }> = {
  confirmed: { tone: "success", label: "Confirmed" }, pending_payment: { tone: "warning", label: "Pending payment" }, completed: { tone: "neutral", label: "Completed" },
  cancelled_by_customer: { tone: "danger", label: "Cancelled" }, cancelled_by_business: { tone: "danger", label: "Cancelled" }, no_show: { tone: "neutral", label: "No show" },
  refunded: { tone: "neutral", label: "Refunded" }, expired: { tone: "danger", label: "Expired" },
};

export function Icon({ as: I, size = ICON.size, color = c.ink }: { as: LucideIcon; size?: number; color?: string }) {
  return <I size={size} color={color} strokeWidth={ICON.stroke} />;
}

/* ───────────── text ───────────── */
export function PageTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: sp.lg }}>
      <View style={{ flex: 1, paddingRight: sp.md }}>
        <Text style={t.title} accessibilityRole="header">{title}</Text>
        {subtitle ? <Text style={t.sub}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}
export function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: sp.xl, marginBottom: sp.sm }}>
      <Text style={t.label}>{String(children).toUpperCase()}</Text>{right}
    </View>
  );
}
/* drop-ins for the old ui.tsx names */
export const Eyebrow = ({ children }: { children: React.ReactNode }) => <Text style={[t.label, { marginBottom: 2 }]}>{String(children).toUpperCase()}</Text>;
export const Display = ({ children }: { children: React.ReactNode; size?: number }) => <Text style={t.title}>{children}</Text>;

/* ───────────── layout ───────────── */
export function Page({ children, refresh }: { children: React.ReactNode; refresh?: React.ReactElement }) {
  const { width } = useWindowDimensions();
  return (
    <ScrollView style={{ backgroundColor: c.ivory }} refreshControl={refresh} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: width >= 768 ? sp.xxl : sp.lg, paddingBottom: 56 }}>
      <View style={{ width: "100%", maxWidth: 960, alignSelf: "center" }}>{children}</View>
    </ScrollView>
  );
}
export function Card({ children, style, padded = true }: { children: React.ReactNode; style?: object; padded?: boolean }) {
  return <View style={[{ backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: radius, padding: padded ? sp.lg : 0 }, style]}>{children}</View>;
}
export function Divider() { return <View style={{ height: 1, backgroundColor: c.line }} />; }

/* ───────────── data display ───────────── */
export function KPI({ label, value, hint, icon: I }: { label: string; value: string | number; hint?: string; icon: LucideIcon }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: 150, minWidth: 140 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={t.kpiLabel}>{label}</Text><Icon as={I} size={16} color={c.stone} />
      </View>
      <Text style={t.kpiValue}>{value}</Text>
      {hint ? <Text style={t.caption}>{hint}</Text> : null}
    </Card>
  );
}
export function Badge({ label, tone: k = "neutral" }: { label: string; tone?: Tone }) {
  const v = tone[k];
  return <View style={{ backgroundColor: v.bg, borderColor: v.border, borderWidth: 1, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" }}><Text style={{ color: v.fg, fontSize: 11, fontWeight: "600" }}>{label}</Text></View>;
}
export const StatusBadge = ({ status }: { status: string }) => <Badge label={BOOKING_TONE[status]?.label ?? status} tone={BOOKING_TONE[status]?.tone ?? "neutral"} />;

export function Row({ icon: I, title, subtitle, right, onPress, disabled, last }: { icon?: LucideIcon; title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; disabled?: boolean; last?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress || disabled} accessibilityRole={onPress ? "button" : undefined} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingVertical: sp.md, paddingHorizontal: sp.lg, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.line, backgroundColor: pressed ? c.sand : "transparent", opacity: disabled ? 0.55 : 1 }]}>
      {I ? <View style={{ width: 28 }}><Icon as={I} /></View> : null}
      <View style={{ flex: 1 }}><Text style={t.rowTitle}>{title}</Text>{subtitle ? <Text style={t.caption}>{subtitle}</Text> : null}</View>
      {right}{onPress && !disabled ? <Icon as={ChevronRight} size={16} color={c.stone} /> : null}
    </Pressable>
  );
}
export function Group({ children }: { children: React.ReactNode }) {
  return <Card padded={false} style={{ overflow: "hidden" }}>{children}</Card>;
}

export function EmptyState({ icon: I = Inbox, title, body, action }: { icon?: LucideIcon; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: sp.xxl }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.sand, alignItems: "center", justifyContent: "center", marginBottom: sp.md }}><Icon as={I} size={20} color={c.stone} /></View>
      <Text style={[t.rowTitle, { textAlign: "center" }]}>{title}</Text>
      {body ? <Text style={[t.caption, { textAlign: "center", marginTop: 4, maxWidth: 320, lineHeight: 18 }]}>{body}</Text> : null}
      {action ? <View style={{ marginTop: sp.lg }}>{action}</View> : null}
    </Card>
  );
}
export function Loading({ label = "Loading" }: { label?: string }) {
  return <View style={{ paddingVertical: sp.xxl, alignItems: "center" }}><ActivityIndicator color={c.stone} /><Text style={[t.caption, { marginTop: sp.sm }]}>{label}</Text></View>;
}
export function Avatar({ name, uri, size = 36 }: { name?: string | null; uri?: string | null; size?: number }) {
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.sand }} />;
  const initials = (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  return <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: size * 0.36, fontWeight: "600", color: c.stone }}>{initials}</Text></View>;
}

/* ───────────── controls ───────────── */
type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ title, onPress, variant = "primary", disabled, icon: I, size = "md", full = false }: { title: string; onPress?: () => void; variant?: Variant; disabled?: boolean; icon?: LucideIcon; size?: "sm" | "md"; full?: boolean }) {
  const styles: Record<Variant, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.ink, fg: c.ivory, border: c.ink }, secondary: { bg: c.paper, fg: c.ink, border: c.line },
    ghost: { bg: "transparent", fg: c.ink, border: "transparent" }, danger: { bg: c.paper, fg: tone.danger.fg, border: tone.danger.border },
  };
  const v = styles[variant];
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [{ minHeight: size === "sm" ? 36 : 44, paddingHorizontal: size === "sm" ? 12 : 16, borderRadius: radius, borderWidth: 1, backgroundColor: v.bg, borderColor: v.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, alignSelf: full ? "stretch" : "flex-start" }]}>
      {I ? <Icon as={I} size={16} color={v.fg} /> : null}
      <Text style={{ color: v.fg, fontSize: 14, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}
export function Input(props: TextInputProps & { label: string; hint?: string }) {
  const { label, hint, ...rest } = props;
  return (
    <View style={{ marginBottom: sp.md }}>
      <Text style={t.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor="#9a928a" autoCapitalize="none" {...rest} style={[t.input, rest.multiline && { minHeight: 88, paddingTop: 10, textAlignVertical: "top" }]} />
      {hint ? <Text style={[t.caption, { marginTop: 4 }]}>{hint}</Text> : null}
    </View>
  );
}
export function Notice({ children, kind = "info" }: { children: React.ReactNode; kind?: "info" | "error" | "success" | "warning" }) {
  const v = kind === "error" ? tone.danger : kind === "success" ? tone.success : kind === "warning" ? tone.warning : tone.neutral;
  return <View style={{ backgroundColor: v.bg, borderColor: v.border, borderWidth: 1, borderRadius: radius, padding: sp.md, marginVertical: sp.sm }}><Text style={{ color: v.fg, fontSize: 13, lineHeight: 19 }}>{children}</Text></View>;
}
/** A compact filter/segment control. */
export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: c.sand, borderRadius: radius, padding: 3 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: value === o.value }}
          style={{ flex: 1, minHeight: 34, alignItems: "center", justifyContent: "center", borderRadius: 4, backgroundColor: value === o.value ? c.paper : "transparent", borderWidth: value === o.value ? 1 : 0, borderColor: c.line }}>
          <Text style={{ fontSize: 13, fontWeight: value === o.value ? "600" : "400", color: value === o.value ? c.ink : c.stone }}>{o.label}</Text>
        </Pressable>))}
    </View>
  );
}
export { CircleHelp };

const t = StyleSheet.create({
  title: { fontSize: 22, fontWeight: "600", color: c.ink, letterSpacing: -0.2 },
  sub: { fontSize: 13, color: c.stone, marginTop: 2, lineHeight: 18 },
  label: { fontSize: 11, fontWeight: "600", color: c.stone, letterSpacing: 0.8 },
  rowTitle: { fontSize: 15, color: c.ink },
  caption: { fontSize: 12, color: c.stone },
  kpiLabel: { fontSize: 12, color: c.stone },
  kpiValue: { fontSize: 24, fontWeight: "600", color: c.ink, marginTop: 6, marginBottom: 2 },
  fieldLabel: { fontSize: 12, fontWeight: "600", color: c.stone, marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderColor: c.line, borderRadius: radius, backgroundColor: c.paper, paddingHorizontal: 12, fontSize: 15, color: c.ink },
});
