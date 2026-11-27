import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../src/components/ui";
import { Check, Chips, HM, HoursEditor, Label, defaultHours } from "../../src/components/forms";
import { CATEGORIES } from "../../src/config/site";
import { normalizePHMobile } from "../../src/config/locale";
import { useAuth } from "../../src/lib/auth";
import { useAsync } from "../../src/lib/hooks";
import {
  fetchApplication, fetchDocuments, fetchRequirements, pickAndUploadDocument, removeDocument, saveApplication, submitApplication, type Application, type ApplicantRole, type BusinessType,
} from "../../src/lib/applications";
import { c } from "../../src/theme";

const STEPS = ["Applicant", "Business", "Details", "Documents", "Review"];
const ROLES: { value: ApplicantRole; label: string }[] = [{ value: "owner", label: "Owner" }, { value: "co_owner", label: "Co-owner" }, { value: "authorized_representative", label: "Authorized representative" }];
const TYPES: { value: BusinessType; label: string }[] = [
  { value: "solo_professional", label: "Solo professional" }, { value: "home_based", label: "Home-based business" }, { value: "salon", label: "Salon" },
  { value: "studio", label: "Studio" }, { value: "multi_location", label: "Multi-location business" }];
const REGIONS = ["NCR", "CAR", "Region I", "Region II", "Region III", "Region IV-A", "MIMAROPA", "Region V", "Region VI", "Region VII", "Region VIII", "Region IX", "Region X", "Region XI", "Region XII", "Region XIII (Caraga)", "BARMM"];
const TERMS_VERSION = "draft-2026-11";

const toInt = (v: string) => (v.trim() === "" ? null : Math.max(0, parseInt(v, 10) || 0));

export default function Apply() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { data: loaded, loading } = useAsync(() => fetchApplication(String(id)), [id]);
  const [app, setApp] = useState<Application>();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [phoneRaw, setPhoneRaw] = useState("");
  const [servicesText, setServicesText] = useState("");
  const [teamText, setTeamText] = useState("");
  const [volumeText, setVolumeText] = useState("");
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const docsQ = useAsync(() => fetchDocuments(String(id)), [id]);
  const reqQ = useAsync(() => (app?.business_type ? fetchRequirements(app.business_type) : Promise.resolve([])), [app?.business_type]);

  useEffect(() => {
    if (!loaded || app) return;
    setApp({ ...loaded, operating_hours: loaded.operating_hours ?? null });
    setPhoneRaw(loaded.applicant_phone ?? "");
    setServicesText((loaded.services_offered ?? []).join(", "));
    setTeamText(loaded.team_size?.toString() ?? "");
    setVolumeText(loaded.monthly_appointments_estimate?.toString() ?? "");
    setTerms(!!loaded.terms_accepted_at); setPrivacy(!!loaded.privacy_accepted_at);
    if (loaded.status === "info_required") setStep(4);
  }, [loaded, app]);

  if (loading || !app) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (app.status !== "draft" && app.status !== "info_required") {
    return <View style={{ padding: 24 }}><Text>This application can no longer be edited.</Text><View style={{ height: 12 }} /><Button title="View details" onPress={() => router.replace({ pathname: "/application/[id]", params: { id: app.id } })} /></View>;
  }
  const patch = (p: Partial<Application>) => setApp((a) => ({ ...a!, ...p }));
  const social = app.social_links ?? {};
  const hours = app.operating_hours ?? defaultHours();
  const docs = docsQ.data ?? [];
  const reqs = reqQ.data ?? [];
  const needsAuthority = app.applicant_role === "authorized_representative";

  function validate(s: number): string | null {
    if (s === 0) {
      if (!app!.legal_name?.trim()) return "Enter your full legal name.";
      if (!/^\S+@\S+\.\S+$/.test(app!.applicant_email ?? "")) return "Enter a valid email address.";
      if (!normalizePHMobile(phoneRaw)) return "Enter a valid Philippine mobile number (e.g. 0917 123 4567).";
      if (!app!.applicant_city?.trim() || !app!.applicant_province?.trim()) return "Enter your city and province.";
      if (!app!.applicant_role) return "Select your role in the business.";
    }
    if (s === 1) {
      if (!app!.business_name?.trim()) return "Enter the business name.";
      if (!app!.category_slugs?.length) return "Choose at least one category.";
      if (!app!.description?.trim()) return "Describe your business.";
      if (!app!.street_address?.trim() || !app!.city_municipality?.trim() || !app!.province?.trim() || !app!.region) return "Complete the business address, city, province and region.";
      if (!app!.business_phone?.trim()) return "Enter a business contact number.";
      if (app!.business_email && !/^\S+@\S+\.\S+$/.test(app!.business_email)) return "Enter a valid business email or leave it blank.";
    }
    if (s === 2) {
      if (!app!.business_type) return "Select your business type.";
      if (!toInt(teamText) || toInt(teamText)! < 1) return "Enter how many people work in the business (at least 1).";
      if (!servicesText.split(",").some((x) => x.trim())) return "List the services you offer, separated by commas.";
      for (const h of hours) if (!h.is_closed && (!HM.test(h.opens ?? "") || !HM.test(h.closes ?? "") || h.closes! <= h.opens!)) return "Check your operating hours: use HH:MM and close after opening.";
    }
    return null;
  }

  function stepPatch(s: number): Record<string, unknown> {
    if (s === 0) return { legal_name: app!.legal_name?.trim(), applicant_email: app!.applicant_email?.trim(), applicant_phone: normalizePHMobile(phoneRaw), applicant_city: app!.applicant_city?.trim(), applicant_province: app!.applicant_province?.trim(), applicant_role: app!.applicant_role };
    if (s === 1) return { business_name: app!.business_name?.trim(), category_slugs: app!.category_slugs, description: app!.description?.trim(), street_address: app!.street_address?.trim(), barangay: app!.barangay?.trim() || null, city_municipality: app!.city_municipality?.trim(), province: app!.province?.trim(), region: app!.region, business_phone: app!.business_phone?.trim(), business_email: app!.business_email?.trim() || null, social_links: Object.fromEntries(Object.entries(social).filter(([, v]) => v?.trim())), website: app!.website?.trim() || null };
    if (s === 2) return { business_type: app!.business_type, team_size: toInt(teamText), services_offered: servicesText.split(",").map((x) => x.trim()).filter(Boolean), monthly_appointments_estimate: toInt(volumeText), operating_hours: hours.map((h) => h.is_closed ? { ...h, opens: null, closes: null } : h) };
    return {};
  }

  async function persist(s: number) {
    const p = stepPatch(s);
    if (Object.keys(p).length === 0) return true;
    const { error } = await saveApplication(app!.id, p);
    if (error) { setError("Couldn't save your progress. Please try again."); return false; }
    return true;
  }
  async function next() {
    setError(undefined);
    const v = validate(step); if (v) return setError(v);
    setBusy(true); const ok = await persist(step); setBusy(false);
    if (ok) setStep(step + 1);
  }
  async function jump(s: number) { if (step < 3) await persist(step); setError(undefined); setStep(s); }

  async function upload(docType: string) {
    setError(undefined); setBusy(true);
    const r = await pickAndUploadDocument(app!.id, session!.user.id, docType);
    setBusy(false);
    if ("error" in r) setError(r.error); else if ("ok" in r) docsQ.reload();
  }
  async function submit() {
    setError(undefined);
    for (let s = 0; s < 3; s++) { const v = validate(s); if (v) { setStep(s); return setError(v); } }
    if (!terms || !privacy) return setError("You must accept the business terms and the privacy policy.");
    setBusy(true);
    const now = new Date().toISOString();
    const { error: e1 } = await saveApplication(app!.id, { ...stepPatch(2), terms_accepted_at: now, privacy_accepted_at: now, terms_version: TERMS_VERSION });
    if (e1) { setBusy(false); return setError("Couldn't save your application."); }
    const r = await submitApplication(app!.id);
    setBusy(false);
    if ("error" in r) return setError(r.error.replace(/^.*?:\s*/, ""));
    router.replace({ pathname: "/application/[id]", params: { id: app!.id } });
  }

  const missing = reqs.filter((r) => r.is_required && !docs.some((d) => d.doc_type === r.doc_type));
  const allReqs = [...reqs, ...(needsAuthority ? [{ id: "authority", doc_type: "proof_of_authority", label: "Proof of authorization to represent the business", description: "Authorization letter, SPA or similar.", is_required: true }] : [])];

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Business application" }} />
      <Eyebrow>{`Step ${step + 1} of 5 · ${STEPS[step]}`}</Eyebrow>
      <View style={{ flexDirection: "row", gap: 4, marginBottom: 16 }}>{STEPS.map((_, i) => <View key={i} style={{ flex: 1, height: 3, backgroundColor: i <= step ? c.ink : c.line }} />)}</View>
      {app.status === "info_required" && !!app.requested_info && <Notice>We need more information: {app.requested_info}</Notice>}

      {step === 0 && <>
        <Display size={28}>About you</Display><View style={{ height: 12 }} />
        <Input label="Full legal name" value={app.legal_name ?? ""} onChangeText={(v) => patch({ legal_name: v })} autoCapitalize="words" />
        <Input label="Email address" value={app.applicant_email ?? ""} onChangeText={(v) => patch({ applicant_email: v })} keyboardType="email-address" />
        <Input label="Mobile number" value={phoneRaw} onChangeText={setPhoneRaw} keyboardType="phone-pad" placeholder="0917 123 4567" />
        <Input label="Residential city" value={app.applicant_city ?? ""} onChangeText={(v) => patch({ applicant_city: v })} autoCapitalize="words" />
        <Input label="Residential province" value={app.applicant_province ?? ""} onChangeText={(v) => patch({ applicant_province: v })} autoCapitalize="words" />
        <Label>Your role in the business</Label>
        <Chips options={ROLES} value={app.applicant_role} onChange={(v) => patch({ applicant_role: v })} />
      </>}

      {step === 1 && <>
        <Display size={28}>Your business</Display><View style={{ height: 12 }} />
        <Input label="Registered or operating name" value={app.business_name ?? ""} onChangeText={(v) => patch({ business_name: v })} autoCapitalize="words" />
        <Label>Categories</Label>
        <Chips multi options={CATEGORIES.map((x) => ({ value: x.slug as string, label: x.name }))} value={app.category_slugs}
          onChange={(v) => patch({ category_slugs: app.category_slugs.includes(v) ? app.category_slugs.filter((x) => x !== v) : [...app.category_slugs, v] })} />
        <Input label="Description" value={app.description ?? ""} onChangeText={(v) => patch({ description: v })} multiline autoCapitalize="sentences" />
        <Input label="Street address" value={app.street_address ?? ""} onChangeText={(v) => patch({ street_address: v })} autoCapitalize="words" />
        <Input label="Barangay" value={app.barangay ?? ""} onChangeText={(v) => patch({ barangay: v })} autoCapitalize="words" />
        <Input label="City / municipality" value={app.city_municipality ?? ""} onChangeText={(v) => patch({ city_municipality: v })} autoCapitalize="words" />
        <Input label="Province" value={app.province ?? ""} onChangeText={(v) => patch({ province: v })} autoCapitalize="words" />
        <Label>Region</Label>
        <Chips options={REGIONS.map((r) => ({ value: r, label: r }))} value={app.region} onChange={(v) => patch({ region: v })} />
        <Input label="Business contact number" value={app.business_phone ?? ""} onChangeText={(v) => patch({ business_phone: v })} keyboardType="phone-pad" />
        <Input label="Business email (optional)" value={app.business_email ?? ""} onChangeText={(v) => patch({ business_email: v })} keyboardType="email-address" />
        <Input label="Instagram (optional)" value={social.instagram ?? ""} onChangeText={(v) => patch({ social_links: { ...social, instagram: v } })} />
        <Input label="Facebook (optional)" value={social.facebook ?? ""} onChangeText={(v) => patch({ social_links: { ...social, facebook: v } })} />
        <Input label="TikTok (optional)" value={social.tiktok ?? ""} onChangeText={(v) => patch({ social_links: { ...social, tiktok: v } })} />
        <Input label="Website (optional)" value={app.website ?? ""} onChangeText={(v) => patch({ website: v })} keyboardType="url" />
      </>}

      {step === 2 && <>
        <Display size={28}>Business details</Display><View style={{ height: 12 }} />
        <Label>Business type</Label>
        <Chips options={TYPES} value={app.business_type} onChange={(v) => patch({ business_type: v })} />
        <Input label="Employees / professionals" value={teamText} onChangeText={setTeamText} keyboardType="number-pad" />
        <Input label="Services offered (comma-separated)" value={servicesText} onChangeText={setServicesText} autoCapitalize="sentences" multiline />
        <Input label="Estimated appointments per month" value={volumeText} onChangeText={setVolumeText} keyboardType="number-pad" />
        <Label>Operating hours (Philippine time)</Label>
        <HoursEditor hours={hours} onChange={(h) => patch({ operating_hours: h })} />
      </>}

      {step === 3 && <>
        <Display size={28}>Supporting documents</Display>
        <Text style={{ color: c.stone, marginVertical: 12, lineHeight: 21 }}>What we ask for depends on your business type. Files are stored privately and only visible to you and HYGIEIA reviewers. PDF, JPG, PNG, WEBP or HEIC, up to 10 MB each.</Text>
        {!app.business_type ? <Notice kind="error">Choose your business type in step 3 first.</Notice> : reqQ.loading ? <ActivityIndicator /> :
          allReqs.map((r) => {
            const mine = docs.filter((d) => d.doc_type === r.doc_type);
            return (
              <View key={r.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 12 }}>
                <Text>{r.label} <Text style={{ color: r.is_required ? c.danger : c.stone, fontSize: 12 }}>{r.is_required ? "Required" : "Optional"}</Text></Text>
                {r.description ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{r.description}</Text> : null}
                {mine.map((d) => (
                  <View key={d.id} style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 8 }}>
                    <Text style={{ flex: 1, fontSize: 13 }} numberOfLines={1}>✓ {d.file_name}</Text>
                    <Pressable onPress={async () => { await removeDocument(d); docsQ.reload(); }}><Text style={{ textDecorationLine: "underline", fontSize: 13 }}>Remove</Text></Pressable>
                  </View>))}
                <View style={{ marginTop: 10 }}><Button title={mine.length ? "Add another file" : "Upload"} variant="secondary" onPress={() => upload(r.doc_type)} disabled={busy} /></View>
              </View>);
          })}
      </>}

      {step === 4 && <>
        <Display size={28}>Review & submit</Display><View style={{ height: 12 }} />
        {([
          [0, "Applicant", [app.legal_name, app.applicant_email, normalizePHMobile(phoneRaw) ?? phoneRaw, `${app.applicant_city ?? ""}, ${app.applicant_province ?? ""}`, app.applicant_role?.replace(/_/g, " ")]],
          [1, "Business", [app.business_name, app.category_slugs.join(", "), `${app.street_address ?? ""}, ${app.barangay ?? ""} ${app.city_municipality ?? ""}, ${app.province ?? ""}, ${app.region ?? ""}`, app.business_phone, app.business_email]],
          [2, "Details", [app.business_type?.replace(/_/g, " "), `${teamText} people · ~${volumeText || "?"} appointments/month`, servicesText]],
          [3, "Documents", docs.length ? docs.map((d) => d.file_name) : ["No documents uploaded"]],
        ] as [number, string, (string | null | undefined)[]][]).map(([s, title, lines]) => (
          <View key={title} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontWeight: "600" }}>{title}</Text><Pressable onPress={() => jump(s)}><Text style={{ textDecorationLine: "underline" }}>Edit</Text></Pressable></View>
            {lines.filter(Boolean).map((l, i) => <Text key={i} style={{ color: c.stone, fontSize: 13, marginTop: 3 }}>{l}</Text>)}
          </View>))}
        {missing.length > 0 && <Notice kind="error">Missing required documents: {missing.map((m) => m.label).join(", ")}</Notice>}
        <Check value={terms} onChange={setTerms}>I agree to the HYGIEIA business terms.</Check>
        <Check value={privacy} onChange={setPrivacy}>I have read the privacy policy and consent to my information and documents being reviewed.</Check>
        <Text style={{ fontSize: 12, color: c.stone, marginBottom: 12 }}>Approval is not automatic. You&apos;ll stay in Customer Mode until your application is approved.</Text>
      </>}

      {error && <Notice kind="error">{error}</Notice>}
      <View style={{ height: 8 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        {step > 0 && <View style={{ flex: 1 }}><Button title="Back" variant="secondary" onPress={() => jump(step - 1)} disabled={busy} /></View>}
        <View style={{ flex: 2 }}>{step < 4 ? <Button title={busy ? "Saving…" : step === 3 ? "Continue to review" : "Save & continue"} onPress={step === 3 ? () => setStep(4) : next} disabled={busy} /> : <Button title={busy ? "Submitting…" : app.status === "info_required" ? "Resubmit application" : "Submit application"} onPress={submit} disabled={busy} />}</View>
      </View>
      {app.status === "draft" && <Pressable onPress={() => Alert.alert("Leave application", "Your progress is saved as a draft. Drafts that stay inactive for 30 days are removed.", [{ text: "OK", onPress: () => router.back() }])} style={{ marginTop: 18 }}><Text style={{ color: c.stone, textAlign: "center", textDecorationLine: "underline" }}>Save and finish later</Text></Pressable>}
    </ScrollView>
  );
}
