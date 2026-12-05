import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Switch, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, CategorySelector, ColorPalette, DesignPreview, GenerationHistory, OptionGroup, PrimaryButton, QuickPresets, RefinementPanel, ReferenceUploader, SectionTitle, StudioHeader } from "../../src/components/aistudio/parts";
import { UsageMeter } from "../../src/components/studio";
import { NAIL_OPTIONS } from "../../src/lib/studio";
import { useStudioWorkspace } from "../../src/lib/useStudioWorkspace";
import { s, serif } from "../../src/theme";

/** AI Studio tab. Layout: one column on phones, two on tablets, wider two-column workspace on web/desktop. */
export default function StudioTab() {
  const w = useStudioWorkspace(); const router = useRouter(); const { width } = useWindowDimensions();
  const [refineOpen, setRefineOpen] = useState(false); const [soon, setSoon] = useState<string | null>(null);
  const wide = width >= 820, pad = width >= 820 ? 32 : 20, maxW = 1180, inner = Math.min(width, maxW) - pad * 2;
  const colW = wide ? (inner - 24) / 2 : inner, previewSize = Math.min(colW - 28, 520);
  const { prefs, setPrefs } = w;

  if (!w.session) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: s.cream }} edges={["top"]}>
        <View style={{ padding: pad }}>
          <StudioHeader onGallery={() => router.push("/login")} />
          <Card style={{ marginTop: 22, alignItems: "center", paddingVertical: 28 }}>
            <Ionicons name="sparkles-outline" size={30} color={s.rose} />
            <Text style={{ fontFamily: serif, fontSize: 22, color: s.ink, marginTop: 10 }}>Sign in to create looks</Text>
            <Text style={{ color: s.muted, textAlign: "center", marginTop: 6 }}>Your designs are private and saved to your account.</Text>
            <PrimaryButton title="Sign in" onPress={() => router.push("/login")} style={{ alignSelf: "stretch", marginTop: 18 }} />
          </Card>
        </View>
      </SafeAreaView>);
  }

  const missing = w.touched && !w.hasInput ? "Add a description or choose a shape, length, style or color." : w.touched && !w.consented && !w.agree ? "Please confirm you're 18 or older and agree to continue." : null;
  const busy = !!w.busy;

  const workspace = (
    <Card>
      <Text style={{ fontFamily: serif, fontSize: 24, color: s.ink }}>Create My Look</Text>
      <Text style={{ color: s.muted, marginTop: 4 }}>Tell us what you're imagining.</Text>

      <SectionTitle>Describe your design</SectionTitle>
      <TextInput value={w.desc} onChangeText={w.setDesc} multiline maxLength={800} editable={!busy} textAlignVertical="top" accessibilityLabel="Describe your design"
        placeholder="Elegant nude nails with chrome accents, almond shape, and a minimalist luxury aesthetic..." placeholderTextColor={s.muted}
        style={{ minHeight: 110, marginTop: 8, borderWidth: 1, borderColor: s.line, backgroundColor: s.cream, borderRadius: 16, padding: 14, color: s.ink, fontSize: 15, lineHeight: 21 }} />
      <Text style={{ alignSelf: "flex-end", color: s.muted, fontSize: 11, marginTop: 4 }}>{w.desc.length}/800</Text>
      <QuickPresets onPick={w.setDesc} />

      <OptionGroup title="Shape" options={NAIL_OPTIONS.shapes} value={prefs.shape} onChange={(v) => setPrefs({ ...prefs, shape: v })} />
      <OptionGroup title="Length" options={NAIL_OPTIONS.lengths} value={prefs.length} onChange={(v) => setPrefs({ ...prefs, length: v })} />
      <OptionGroup title="Style" options={NAIL_OPTIONS.styles} value={prefs.style} onChange={(v) => setPrefs({ ...prefs, style: v })} />
      <ColorPalette value={prefs.colors ?? []} onChange={(v) => setPrefs({ ...prefs, colors: v.length ? v : undefined })} />
      <OptionGroup title="Occasion" options={NAIL_OPTIONS.occasions} value={prefs.occasion} onChange={(v) => setPrefs({ ...prefs, occasion: v })} />
      <ReferenceUploader ref_={w.ref} busy={w.refBusy} onPick={w.pickReference} onRemove={() => w.setRef(null)} disabled={busy} />

      {!w.consented && (
        <View style={{ marginTop: 20, backgroundColor: s.blush, borderRadius: 16, padding: 14 }}>
          <Text style={{ color: s.ink, fontWeight: "600" }}>Before your first design</Text>
          <Text style={{ color: s.muted, marginTop: 6, lineHeight: 19, fontSize: 13 }}>Your description{w.ref ? " and reference photo are" : " is"} sent securely to our AI image provider to create the design. We don't use your photos or designs to train AI models, nothing is published, and you can delete anything at any time. You must be 18 or older.</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 }}>
            <Switch value={w.agree} onValueChange={w.setAgree} trackColor={{ true: s.rose }} accessibilityLabel="I'm 18 or older and I agree" />
            <Text style={{ flex: 1, color: s.ink, fontSize: 13 }}>I'm 18 or older and I agree.</Text>
          </View>
        </View>)}

      {w.usage && <View style={{ marginTop: 18 }}><UsageMeter usage={w.usage} /></View>}
      {!!(w.blocked || missing) && <Text accessibilityRole="alert" style={{ color: s.roseDeep, marginTop: 12, fontSize: 13 }}>{w.blocked ?? missing}</Text>}
      {!w.current && !!w.err && !busy && <Text accessibilityRole="alert" style={{ color: s.roseDeep, marginTop: 12, fontSize: 13 }}>{w.err}</Text>}
      <PrimaryButton title="Generate My Design" icon="sparkles" loading={w.busy === "create"} disabled={busy || !!w.blocked} onPress={() => w.create()} style={{ marginTop: 16 }} />
    </Card>);

  const preview = (
    <View>
      <DesignPreview current={w.current} busy={busy} err={w.err} saved={!!w.current && w.saved.has(w.current.id)} canRetry={w.retryable} size={previewSize}
        onRetry={() => (w.current ? w.regenerate() : w.create())} onCancel={w.cancel} onSave={() => w.current && w.toggleSaved(w.current)} onRegenerate={w.regenerate}
        onRefine={() => setRefineOpen(true)} onOpen={() => w.current && router.push({ pathname: "/studio/design/[id]", params: { id: w.current.id } })} />
      {w.current && w.err && w.current.url && <Text accessibilityRole="alert" style={{ color: s.roseDeep, marginTop: 10, fontSize: 13 }}>{w.err}</Text>}
      {refineOpen && !!w.current?.url && <RefinementPanel busy={busy} onRefine={w.refine} onClose={() => setRefineOpen(false)} />}
      <Text style={{ color: s.muted, fontSize: 11, marginTop: 12, lineHeight: 16 }}>AI-generated concept. It isn't work completed by any business, and a professional may not be able to reproduce it exactly.</Text>
    </View>);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: s.cream }} edges={["top"]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: pad, paddingBottom: 50, alignSelf: "center", width: "100%", maxWidth: maxW }}>
        <StudioHeader onGallery={() => router.push("/studio/gallery")} />
        <View style={{ marginTop: 18 }}>
          <CategorySelector cats={w.cats} onSoon={(n) => setSoon(`${n} designs are coming soon. Nails are available now.`)} />
          {!!soon && <Text style={{ color: s.muted, fontSize: 13, marginTop: 6 }}>{soon}</Text>}
        </View>
        <View style={{ flexDirection: wide ? "row" : "column", gap: 24, marginTop: 18, alignItems: "flex-start" }}>
          <View style={{ width: colW }}>{workspace}</View>
          <View style={{ width: colW }}>{preview}</View>
        </View>
        <GenerationHistory items={w.history} onOpen={(g) => { w.open(g); setRefineOpen(false); }} onViewAll={() => router.push("/studio/gallery")} />
      </ScrollView>
    </SafeAreaView>);
}
