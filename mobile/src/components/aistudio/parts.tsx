import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { REFINE_IDEAS, StudioCategory, Generation, summarize } from "../../lib/studio";
import { SWATCHES, s, serif } from "../../theme";

type Icon = keyof typeof Ionicons.glyphMap;

export function StudioHeader({ onGallery }: { onGallery: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Ionicons name="sparkles" size={14} color={s.rose} /><Text style={{ fontSize: 11, letterSpacing: 2.4, color: s.rose }}>AI STUDIO</Text>
        </View>
        <Text accessibilityRole="header" style={{ fontFamily: serif, fontSize: 32, lineHeight: 38, color: s.ink, marginTop: 6 }}>Dream it. Design it. See it.</Text>
        <Text style={{ color: s.muted, fontSize: 15, marginTop: 6 }}>Create your perfect beauty look with AI.</Text>
      </View>
      <Pressable onPress={onGallery} accessibilityRole="button" accessibilityLabel="Open My Gallery"
        style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: s.blushDeep, backgroundColor: s.card, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14 }}>
        <Ionicons name="images-outline" size={16} color={s.roseDeep} /><Text style={{ color: s.roseDeep, fontSize: 13, fontWeight: "600" }}>My Gallery</Text>
      </Pressable>
    </View>);
}

const CAT_ICON: Record<string, Icon> = { nails: "hand-left-outline", hair: "cut-outline", lashes: "eye-outline", tattoos: "brush-outline" };
export function CategorySelector({ cats, onSoon }: { cats: StudioCategory[]; onSoon: (name: string) => void }) {
  const list = cats.length ? cats : [{ slug: "nails", name: "Nails", is_active: true }];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
      {list.map((k) => {
        const on = k.slug === "nails";
        return (
          <Pressable key={k.slug} onPress={() => { if (!k.is_active) onSoon(k.name); }} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !k.is_active }}
            style={{ alignItems: "center", gap: 6, minWidth: 84, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: on ? s.rose : s.line, backgroundColor: on ? s.roseSoft : s.card, opacity: k.is_active ? 1 : 0.75 }}>
            <Ionicons name={CAT_ICON[k.slug] ?? "sparkles-outline"} size={22} color={on ? s.roseDeep : s.muted} />
            <Text style={{ color: on ? s.roseDeep : s.ink, fontSize: 13, fontWeight: on ? "600" : "400" }}>{k.name}</Text>
            {!k.is_active && <Text style={{ fontSize: 9, letterSpacing: 1, color: s.muted }}>COMING SOON</Text>}
          </Pressable>);
      })}
    </ScrollView>);
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={{ backgroundColor: s.card, borderRadius: 22, borderWidth: 1, borderColor: s.line, padding: 18, ...style }}>{children}</View>;
}
export function SectionTitle({ children, hint }: { children: string; hint?: string }) {
  return (
    <View style={{ marginTop: 18 }}>
      <Text style={{ fontSize: 11, letterSpacing: 2.2, color: s.muted }}>{children.toUpperCase()}</Text>
      {!!hint && <Text style={{ fontSize: 12, color: s.muted, marginTop: 2 }}>{hint}</Text>}
    </View>);
}

export function Pill({ label, on, onPress, disabled }: { label: string; on?: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: !!on, disabled }}
      style={{ paddingVertical: 9, paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, borderColor: on ? s.rose : s.line, backgroundColor: on ? s.rose : s.card, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ color: on ? "#fff" : s.ink, fontSize: 13, textTransform: "capitalize" }}>{label}</Text>
    </Pressable>);
}
/** Single-select option group (tap again to clear). */
export function OptionGroup({ title, options, value, onChange }: { title: string; options: readonly string[]; value?: string; onChange: (v?: string) => void }) {
  return (
    <View>
      <SectionTitle>{title}</SectionTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
        {options.map((o) => <Pill key={o} label={o} on={value === o} onPress={() => onChange(value === o ? undefined : o)} />)}
      </View>
    </View>);
}

/** Multi-select colour swatches plus a custom colour field (up to 5). */
export function ColorPalette({ value, onChange, max = 5 }: { value: string[]; onChange: (v: string[]) => void; max?: number }) {
  const [custom, setCustom] = useState("");
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : value.length < max ? [...value, n] : value);
  const addCustom = () => { const t = custom.trim().toLowerCase().slice(0, 30); if (t && !value.includes(t) && value.length < max) onChange([...value, t]); setCustom(""); };
  const customs = value.filter((v) => !SWATCHES.some((w) => w.name === v));
  return (
    <View>
      <SectionTitle hint={`Pick up to ${max}`}>Colors</SectionTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10 }}>
        {SWATCHES.map((w) => {
          const on = value.includes(w.name);
          return (
            <Pressable key={w.name} onPress={() => toggle(w.name)} accessibilityRole="button" accessibilityLabel={w.name} accessibilityState={{ selected: on }} style={{ alignItems: "center", width: 56 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: w.hex, borderWidth: on ? 3 : 1, borderColor: on ? s.rose : s.line, alignItems: "center", justifyContent: "center" }}>
                {on && <Ionicons name="checkmark" size={18} color={w.hex === "#1b1816" || w.name === "burgundy" || w.name === "red" ? "#fff" : s.roseDeep} />}
              </View>
              <Text numberOfLines={1} style={{ fontSize: 10, color: s.muted, marginTop: 4, textTransform: "capitalize" }}>{w.name}</Text>
            </Pressable>);
        })}
      </View>
      {customs.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {customs.map((x) => <Pill key={x} label={`${x}  ✕`} on onPress={() => toggle(x)} />)}
        </View>)}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
        <TextInput value={custom} onChangeText={setCustom} onSubmitEditing={addCustom} maxLength={30} placeholder="Custom color, e.g. dusty mauve" placeholderTextColor={s.muted} accessibilityLabel="Custom color"
          style={{ flex: 1, borderWidth: 1, borderColor: s.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, color: s.ink, backgroundColor: s.cream }} />
        <Pressable onPress={addCustom} accessibilityRole="button" accessibilityLabel="Add custom color" style={{ borderRadius: 12, borderWidth: 1, borderColor: s.rose, paddingHorizontal: 14, justifyContent: "center" }}>
          <Text style={{ color: s.roseDeep }}>Add</Text></Pressable>
      </View>
    </View>);
}

export const PRESETS: { label: string; text: string }[] = [
  { label: "Soft nude chrome", text: "Elegant nude nails with chrome accents, almond shape, and a minimalist luxury aesthetic" },
  { label: "Modern french", text: "Modern French tips with a thin pearl line, short squoval shape, clean and natural" },
  { label: "Bridal pearl", text: "Sheer milky pink bridal nails with delicate pearl details and a soft glossy finish" },
  { label: "Cherry glam", text: "Glossy cherry red nails, medium coffin shape, with tiny gold foil accents" },
];
export function QuickPresets({ onPick }: { onPick: (text: string) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
      {PRESETS.map((p) => (
        <Pressable key={p.label} onPress={() => onPick(p.text)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, backgroundColor: s.blush }}>
          <Ionicons name="sparkles-outline" size={12} color={s.roseDeep} /><Text style={{ color: s.roseDeep, fontSize: 12 }}>{p.label}</Text>
        </Pressable>))}
    </View>);
}

export function ReferenceUploader({ ref_, busy, onPick, onRemove, disabled }: { ref_: { uri: string } | null; busy: boolean; onPick: (camera: boolean) => void; onRemove: () => void; disabled?: boolean }) {
  return (
    <View>
      <SectionTitle hint="Optional. Stays private and is only used to create this design.">Reference photo</SectionTitle>
      <View style={{ marginTop: 10 }}>
        {ref_ ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <Image source={{ uri: ref_.uri }} accessibilityLabel="Your reference photo" style={{ width: 84, height: 84, borderRadius: 14, backgroundColor: s.blush }} />
            <View style={{ gap: 8 }}>
              <Pressable onPress={() => onPick(false)} disabled={disabled}><Text style={{ color: s.roseDeep }}>Replace photo</Text></Pressable>
              <Pressable onPress={onRemove} disabled={disabled}><Text style={{ color: s.muted, textDecorationLine: "underline" }}>Remove</Text></Pressable>
            </View>
          </View>
        ) : busy ? <ActivityIndicator color={s.rose} /> : (
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable onPress={() => onPick(false)} disabled={disabled} accessibilityRole="button" style={dash}><Ionicons name="cloud-upload-outline" size={20} color={s.rose} /><Text style={{ color: s.roseDeep, fontSize: 13 }}>Upload photo</Text></Pressable>
            <Pressable onPress={() => onPick(true)} disabled={disabled} accessibilityRole="button" style={dash}><Ionicons name="camera-outline" size={20} color={s.rose} /><Text style={{ color: s.roseDeep, fontSize: 13 }}>Take photo</Text></Pressable>
          </View>)}
      </View>
    </View>);
}
const dash = { flex: 1, alignItems: "center", gap: 6, paddingVertical: 16, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: s.blushDeep, backgroundColor: s.cream } as const;

/** Result area: empty, loading, error with retry, or the real image with Save / Regenerate / Refine. */
export function DesignPreview(p: { current: Generation | null; busy: boolean; err: string | null; saved: boolean; canRetry: boolean; onRetry: () => void; onCancel: () => void; onSave: () => void; onRegenerate: () => void; onRefine: () => void; onOpen: () => void; size: number }) {
  const { current: g, size } = p;
  return (
    <Card style={{ padding: 14 }}>
      <View style={{ width: size, height: size, alignSelf: "center", borderRadius: 18, overflow: "hidden", backgroundColor: s.blush, alignItems: "center", justifyContent: "center" }}>
        {p.busy ? (
          <View style={{ alignItems: "center", padding: 20 }}>
            <ActivityIndicator size="large" color={s.rose} />
            <Text style={{ color: s.roseDeep, marginTop: 14, fontFamily: serif, fontSize: 18 }}>Creating your design…</Text>
            <Text style={{ color: s.muted, fontSize: 12, marginTop: 4, textAlign: "center" }}>This can take up to a minute. Keep the app open.</Text>
            <Pressable onPress={p.onCancel} style={{ marginTop: 12 }}><Text style={{ color: s.roseDeep, textDecorationLine: "underline" }}>Cancel</Text></Pressable>
          </View>
        ) : g?.url ? (
          <Pressable onPress={p.onOpen} accessibilityLabel={`AI-generated design: ${g.title ?? ""}`} style={{ width: "100%", height: "100%" }}>
            <Image source={{ uri: g.url }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
            <View style={{ position: "absolute", top: 10, left: 10, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
              <Ionicons name="sparkles" size={11} color={s.rose} /><Text style={{ fontSize: 10, letterSpacing: 1, color: s.rose }}>AI-GENERATED</Text>
            </View>
          </Pressable>
        ) : p.err ? (
          <View style={{ alignItems: "center", padding: 20 }}>
            <Ionicons name="alert-circle-outline" size={30} color={s.roseDeep} />
            <Text style={{ color: s.ink, textAlign: "center", marginTop: 8 }}>{p.err}</Text>
            {p.canRetry && <Pressable onPress={p.onRetry} accessibilityRole="button" style={{ marginTop: 12, paddingVertical: 9, paddingHorizontal: 18, borderRadius: 999, backgroundColor: s.rose }}><Text style={{ color: "#fff" }}>Try again</Text></Pressable>}
          </View>
        ) : (
          <View style={{ alignItems: "center", padding: 24 }}>
            <Ionicons name="sparkles-outline" size={34} color={s.rose} />
            <Text style={{ fontFamily: serif, fontSize: 20, color: s.ink, marginTop: 10, textAlign: "center" }}>Your design will appear here</Text>
            <Text style={{ color: s.muted, fontSize: 13, marginTop: 4, textAlign: "center" }}>Describe your look, choose your details, then tap Generate.</Text>
          </View>)}
      </View>
      {g?.url && !p.busy && (
        <>
          <Text numberOfLines={2} style={{ fontFamily: serif, fontSize: 20, color: s.ink, marginTop: 14 }}>{g.title ?? "Nail design"}</Text>
          <Text numberOfLines={2} style={{ color: s.muted, fontSize: 12, marginTop: 2 }}>{summarize(g.preferences)}</Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
            <Action icon={p.saved ? "heart" : "heart-outline"} label={p.saved ? "Saved" : "Save"} on={p.saved} onPress={p.onSave} />
            <Action icon="refresh-outline" label="Regenerate" onPress={p.onRegenerate} />
            <Action icon="color-wand-outline" label="Refine" onPress={p.onRefine} />
          </View>
        </>)}
    </Card>);
}
function Action({ icon, label, onPress, on }: { icon: Icon; label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, paddingVertical: 11, borderRadius: 14, borderWidth: 1, borderColor: on ? s.rose : s.line, backgroundColor: on ? s.roseSoft : s.cream }}>
      <Ionicons name={icon} size={16} color={s.roseDeep} /><Text style={{ color: s.roseDeep, fontSize: 13 }}>{label}</Text>
    </Pressable>);
}

/** Refinement keeps the current design's context: the server refines this exact generation, it never starts over. */
export function RefinementPanel({ busy, onRefine, onClose }: { busy: boolean; onRefine: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <Card style={{ marginTop: 14 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ fontFamily: serif, fontSize: 20, color: s.ink }}>Refine this design</Text>
        <Pressable onPress={onClose} accessibilityLabel="Close refine panel" hitSlop={10}><Ionicons name="close" size={20} color={s.muted} /></Pressable>
      </View>
      <Text style={{ color: s.muted, fontSize: 12, marginTop: 2 }}>We change this design instead of starting over. Each refinement uses one design from your month.</Text>
      <TextInput value={text} onChangeText={setText} editable={!busy} maxLength={300} placeholder="e.g. make it shorter and more natural" placeholderTextColor={s.muted} accessibilityLabel="Refinement instruction"
        style={{ borderWidth: 1, borderColor: s.line, borderRadius: 14, padding: 12, color: s.ink, backgroundColor: s.cream, marginTop: 12 }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        {REFINE_IDEAS.map((x) => <Pill key={x} label={x} onPress={() => !busy && onRefine(x)} disabled={busy} />)}
      </View>
      <PrimaryButton title="Refine" disabled={busy || text.trim().length < 3} onPress={() => { onRefine(text); setText(""); }} style={{ marginTop: 14 }} />
    </Card>);
}

export function PrimaryButton({ title, onPress, disabled, loading, icon, style }: { title: string; onPress: () => void; disabled?: boolean; loading?: boolean; icon?: Icon; style?: object }) {
  return (
    <Pressable onPress={onPress} disabled={disabled || loading} accessibilityRole="button" accessibilityState={{ disabled: !!(disabled || loading) }}
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 16, borderRadius: 999, backgroundColor: disabled ? s.blushDeep : s.rose, ...style }}>
      {loading ? <ActivityIndicator color="#fff" /> : icon ? <Ionicons name={icon} size={18} color="#fff" /> : null}
      <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600", letterSpacing: 0.3 }}>{title}</Text>
    </Pressable>);
}

export function GenerationHistory({ items, onOpen, onViewAll }: { items: Generation[]; onOpen: (g: Generation) => void; onViewAll: () => void }) {
  return (
    <View style={{ marginTop: 26 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <Text style={{ fontFamily: serif, fontSize: 22, color: s.ink }}>Generation History</Text>
        <Pressable onPress={onViewAll} accessibilityRole="button"><Text style={{ color: s.roseDeep, fontSize: 13 }}>View All</Text></Pressable>
      </View>
      {items.length === 0 ? (
        <Text style={{ color: s.muted, marginTop: 10, lineHeight: 20 }}>No designs yet. Your finished designs appear here, private to you.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, marginTop: 12 }}>
          {items.slice(0, 10).map((g) => (
            <Pressable key={g.id} onPress={() => onOpen(g)} accessibilityRole="button" accessibilityLabel={`Open ${g.title ?? "design"}`} style={{ width: 120 }}>
              {g.url ? <Image source={{ uri: g.url }} style={{ width: 120, height: 150, borderRadius: 16, backgroundColor: s.blush }} /> : <View style={{ width: 120, height: 150, borderRadius: 16, backgroundColor: s.blush }} />}
              <Text numberOfLines={1} style={{ fontSize: 12, color: s.ink, marginTop: 5 }}>{g.title ?? "Design"}</Text>
              <Text style={{ fontSize: 10, color: s.muted }}>{new Date(g.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}</Text>
            </Pressable>))}
        </ScrollView>)}
    </View>);
}
