import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { formatManilaDateTime } from "../../src/config/locale";
import { STATUS_COPY, deleteDraft, fetchApplication, fetchDocuments, fetchReviewHistory, startApplication } from "../../src/lib/applications";
import { useAsync } from "../../src/lib/hooks";
import { c } from "../../src/theme";

const ACTION: Record<string, string> = { submitted: "Application submitted", review_started: "Review started", info_requested: "More information requested", info_provided: "Information provided", approved: "Approved", rejected: "Not approved", suspended: "Business suspended", reinstated: "Business reinstated" };

export default function ApplicationDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useAsync(() => fetchApplication(String(id)), [id]);
  const docs = useAsync(() => fetchDocuments(String(id)), [id]);
  const hist = useAsync(() => fetchReviewHistory(String(id)), [id]);
  const a = q.data;
  if (q.loading && !a) return <ActivityIndicator style={{ marginTop: 80 }} />;
  if (!a) return <View style={{ padding: 24 }}><Text>Application not found.</Text></View>;
  const copy = STATUS_COPY[a.status];

  async function reapply() {
    const r = await startApplication(a!.id);
    if ("error" in r) Alert.alert("Couldn't start a new application", r.error.replace(/^.*?:\s*/, ""));
    else router.replace({ pathname: "/apply/[id]", params: { id: r.id } });
  }
  async function discard() {
    Alert.alert("Delete this draft?", "This can't be undone.", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { await deleteDraft(a!.id); router.back(); } }]);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
      <Stack.Screen options={{ title: "Application" }} />
      <Eyebrow>Business application</Eyebrow>
      <Display size={32}>{a.business_name || "Untitled business"}</Display>
      <View style={{ marginTop: 14, borderWidth: 1, borderColor: a.status === "approved" ? c.sage : a.status === "rejected" || a.status === "suspended" ? c.danger : c.ink, backgroundColor: c.paper, padding: 16 }}>
        <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone }}>STATUS</Text>
        <Text style={{ fontSize: 20, marginTop: 4 }}>{copy.label}</Text>
        <Text style={{ color: c.stone, marginTop: 6, lineHeight: 21 }}>{copy.message}</Text>
        {a.status === "info_required" && !!a.requested_info && <Text style={{ marginTop: 10, lineHeight: 21 }}>“{a.requested_info}”</Text>}
        {(a.status === "rejected" || a.status === "suspended") && !!a.decision_reason && <Text style={{ marginTop: 10, lineHeight: 21 }}>Reason: {a.decision_reason}</Text>}
      </View>

      <View style={{ marginTop: 16, gap: 10 }}>
        {(a.status === "draft" || a.status === "info_required") && <Button title={a.status === "draft" ? "Complete application" : "Update and resubmit"} onPress={() => router.push({ pathname: "/apply/[id]", params: { id: a.id } })} />}
        {a.status === "rejected" && <Button title="Reapply" onPress={reapply} />}
        {a.status === "draft" && <Button title="Delete draft" variant="secondary" onPress={discard} />}
      </View>

      <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>SUMMARY</Text>
      <View style={{ borderTopWidth: 1, borderColor: c.line }}>
        {([["Applicant", a.legal_name], ["Role", a.applicant_role?.replace(/_/g, " ")], ["Type", a.business_type?.replace(/_/g, " ")], ["Location", [a.city_municipality, a.province].filter(Boolean).join(", ")], ["Submitted", a.submitted_at ? formatManilaDateTime(a.submitted_at) : "Not yet"]] as [string, string | null | undefined][]).map(([k, v]) => (
          <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line }}><Text style={{ color: c.stone }}>{k}</Text><Text style={{ flex: 1, textAlign: "right", textTransform: "capitalize" }}>{v || "—"}</Text></View>))}
      </View>

      <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>DOCUMENTS</Text>
      {(docs.data ?? []).length === 0 ? <Notice>No documents uploaded.</Notice> : (docs.data ?? []).map((d) => <Text key={d.id} style={{ paddingVertical: 4 }}>✓ {d.file_name}</Text>)}

      <Text style={{ marginTop: 28, marginBottom: 8, fontSize: 11, letterSpacing: 2, color: c.stone }}>HISTORY</Text>
      {(hist.data ?? []).length === 0 ? <Text style={{ color: c.stone }}>Nothing yet.</Text> : (hist.data ?? []).map((h) => (
        <View key={h.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
          <Text>{ACTION[h.action] ?? h.action}</Text>
          <Text style={{ fontSize: 12, color: c.stone }}>{formatManilaDateTime(h.created_at)}</Text>
          {h.reason ? <Text style={{ fontSize: 13, marginTop: 2 }}>{h.reason}</Text> : null}
        </View>))}
    </ScrollView>
  );
}
