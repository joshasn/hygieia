import { useLocalSearchParams, useRouter } from "expo-router";
import { Check, ChevronRight, FilePlus2, UserRound } from "lucide-react-native";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Avatar, Badge, Button, Card, Icon, Loading, Notice, SectionLabel, sp } from "../src/components/biz";
import { STATUS_COPY, startApplication } from "../src/lib/applications";
import { APP_TONE, OPEN_APP, ROLE_LABEL, useWorkspaces } from "../src/lib/workspaces";
import { c } from "../src/theme";

/** Your Workspaces: Customer Mode plus every business this account may operate. Same account, same session. */
export default function Workspaces() {
  const router = useRouter();
  const { active = "customer" } = useLocalSearchParams<{ active?: string }>();
  const { session, authLoading, spaces, apps, loading, error, reload } = useWorkspaces();

  const open = apps.find((a) => OPEN_APP.includes(a.status));
  const latest = open ?? apps[0];

  const toCustomer = () => { router.dismissAll(); router.replace("/"); };
  const toBusiness = (id: string) => router.replace({ pathname: "/w/[id]", params: { id } });

  async function begin(prev?: string) {
    const r = await startApplication(prev);
    if ("error" in r) {
      if (/already have/i.test(r.error) && open) return router.push({ pathname: open.status === "draft" || open.status === "info_required" ? "/apply/[id]" : "/application/[id]", params: { id: open.id } });
      return Alert.alert("Couldn't start an application", r.error.replace(/^.*?:\s*/, ""));
    }
    router.push({ pathname: "/apply/[id]", params: { id: r.id } });
  }

  const Row = ({ onPress, selected, left, title, sub, right, label }: { onPress: () => void; selected: boolean; left: React.ReactNode; title: string; sub: string; right?: React.ReactNode; label: string }) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={label}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: sp.md, minHeight: 64, padding: sp.md, marginBottom: sp.sm, borderRadius: 8, borderWidth: selected ? 1.5 : 1, borderColor: selected ? c.ink : c.line, backgroundColor: pressed ? c.sand : c.paper })}>
      {left}
      <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>{title}</Text><Text numberOfLines={2} style={{ fontSize: 12, color: c.stone, marginTop: 2 }}>{sub}</Text></View>
      {right}
      {selected ? <Icon as={Check} size={18} /> : <Icon as={ChevronRight} size={16} color={c.stone} />}
    </Pressable>);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={{ padding: sp.lg, paddingBottom: sp.xxl, maxWidth: 640, width: "100%", alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: sp.lg }}>
          <Text style={{ fontSize: 22, fontWeight: "600", color: c.ink }}>Your Workspaces</Text>
          <Button title="Close" size="sm" variant="ghost" onPress={() => router.back()} />
        </View>

        {authLoading || (loading && session && spaces.length === 0 && apps.length === 0) ? <Loading /> : !session ? (
          <Card>
            <Text style={{ fontSize: 15, color: c.ink, fontWeight: "600" }}>Sign in to see your workspaces</Text>
            <Text style={{ fontSize: 13, color: c.stone, marginVertical: sp.sm }}>One HYGIEIA account works for booking and for running a business.</Text>
            <Button title="Sign in" onPress={() => router.replace("/login")} />
          </Card>
        ) : (
          <>
            {error ? <><Notice kind="error">{error}</Notice><Button title="Try again" variant="secondary" onPress={reload} /><View style={{ height: sp.lg }} /></> : null}

            <SectionLabel>Customer workspace</SectionLabel>
            <Row selected={active === "customer"} onPress={toCustomer} label="Customer Mode"
              left={<View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Icon as={UserRound} size={20} /></View>}
              title="Customer Mode" sub="Discover, book and manage appointments." right={active === "customer" ? <Badge label="Active" tone="success" /> : undefined} />

            <View style={{ height: sp.lg }} />
            <SectionLabel>Business workspaces</SectionLabel>
            {spaces.length === 0 && !error ? (
              <Card style={{ marginBottom: sp.md }}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>Want to manage your own beauty business?</Text>
                <Text style={{ fontSize: 13, color: c.stone, marginTop: 4, lineHeight: 19 }}>Apply for a business account. Our team reviews every application before a workspace is created.</Text>
              </Card>
            ) : spaces.map((w) => {
              const suspended = w.status === "suspended";
              return <Row key={w.business_id} selected={active === w.business_id} onPress={() => (suspended ? Alert.alert("Workspace suspended", "This business has been suspended. Contact HYGIEIA support for details.") : toBusiness(w.business_id))}
                label={`${w.name}, ${ROLE_LABEL[w.role]}, ${suspended ? "suspended" : "active"}`}
                left={<Avatar name={w.name} uri={w.logo_url} size={40} />} title={w.name}
                sub={`${ROLE_LABEL[w.role]}${w.is_published ? " · Published" : " · Not published"}`}
                right={active === w.business_id ? <Badge label="Active" tone="success" /> : <Badge label={suspended ? "Suspended" : "Active"} tone={suspended ? "danger" : "neutral"} />} />;
            })}

            {spaces.length === 0 || latest ? (
              <View style={{ marginTop: sp.md }}>
                {latest && !(spaces.length > 0 && latest.status === "approved") ? (
                  <Card>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: sp.sm }}>
                      <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontWeight: "600", color: c.ink }}>{latest.business_name || "Business application"}</Text>
                      <Badge label={STATUS_COPY[latest.status].label} tone={APP_TONE[latest.status]} />
                    </View>
                    <Text style={{ fontSize: 13, color: c.stone, marginTop: 6, lineHeight: 19 }}>{STATUS_COPY[latest.status].message}</Text>
                    {latest.status !== "approved" && OPEN_APP.includes(latest.status) || latest.status === "rejected" ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 6 }}>You can enter Business Mode only after approval.</Text> : null}
                    <View style={{ marginTop: sp.md, gap: sp.sm }}>
                      {(latest.status === "draft" || latest.status === "info_required") && <Button title={latest.status === "draft" ? "Continue application" : "Provide requested information"} icon={FilePlus2} onPress={() => router.push({ pathname: "/apply/[id]", params: { id: latest.id } })} />}
                      {latest.status === "rejected" && <Button title="Reapply" onPress={() => begin(latest.id)} />}
                      <Button title="View application details" variant="secondary" onPress={() => router.push({ pathname: "/application/[id]", params: { id: latest.id } })} />
                    </View>
                  </Card>
                ) : <Button title="Apply for a Business Account" icon={FilePlus2} onPress={() => begin()} />}
              </View>
            ) : null}

            {spaces.length > 0 && !open ? <View style={{ marginTop: sp.lg }}><Button title="Apply for another business" variant="secondary" onPress={() => begin(apps.find((a) => a.status === "approved")?.id)} /></View> : null}
            <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.lg, lineHeight: 18 }}>Access is checked by the database each time you enter a workspace. If your access is removed, the workspace disappears from this list.</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
