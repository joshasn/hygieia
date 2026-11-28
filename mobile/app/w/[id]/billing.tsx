import { CreditCard } from "lucide-react-native";
import { Text, View } from "react-native";
import { Badge, Card, EmptyState, Loading, Notice, Page, PageTitle, SectionLabel, Row, Group, sp } from "../../../src/components/biz";
import { formatManilaDateTime, formatPHP } from "../../../src/config/locale";
import { fetchPlanInfo } from "../../../src/lib/billing";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const FEATURE_LABEL: Record<string, string> = { max_staff: "Professionals", max_services: "Services", max_portfolio_items: "Portfolio items", ai_receptionist: "AI Receptionist", ai_marketing: "AI Marketing" };

/** Owner only (enforced by RLS on subscriptions). Shows the real plan; no payment-method storage exists yet. */
export default function Billing() {
  const { ws } = useWorkspace();
  const q = useAsync(() => fetchPlanInfo(ws.business_id), [ws.business_id]);
  if (ws.role !== "owner") return <Page><PageTitle title="Subscription & Billing" /><EmptyState icon={CreditCard} title="Owner only" body="Billing is managed by the business owner." /></Page>;
  const p = q.data;
  const usage: Record<string, number> = { max_staff: p?.staffCount ?? 0, max_services: p?.serviceCount ?? 0 };
  return (
    <Page>
      <PageTitle title="Subscription & Billing" subtitle="Plan and usage for this business" />
      {!p ? <Loading /> : !p.plan ? <EmptyState icon={CreditCard} title="No plan found" /> : <>
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 18, fontWeight: "600", color: c.ink }}>{p.plan.name}</Text>
            <Badge label={p.status ?? "active"} tone={p.status === "active" ? "success" : "warning"} />
          </View>
          <Text style={{ fontSize: 13, color: c.stone, marginTop: 4 }}>{p.plan.price_minor === 0 ? "Free" : `${formatPHP(p.plan.price_minor)} / ${p.plan.billing_interval}`}{p.plan.description ? ` · ${p.plan.description}` : ""}</Text>
          {p.periodEnd ? <Text style={{ fontSize: 12, color: c.stone, marginTop: 6 }}>Current period ends {formatManilaDateTime(p.periodEnd).split(",").slice(0, 2).join(",")}</Text> : null}
        </Card>
        <View style={{ marginTop: sp.lg }}><SectionLabel>Included in your plan</SectionLabel></View>
        <Group>
          {p.features.map((f, i) => (
            <Row key={f.feature_key} title={FEATURE_LABEL[f.feature_key] ?? f.feature_key.replace(/_/g, " ")} last={i === p.features.length - 1}
              subtitle={!f.enabled ? "Not included" : f.limit_value == null ? "Unlimited" : f.feature_key in usage ? `${usage[f.feature_key]} of ${f.limit_value} used` : `Up to ${f.limit_value}`}
              right={<Badge label={f.enabled ? "Included" : "Not included"} tone={f.enabled ? "success" : "neutral"} />} />))}
        </Group>
        <View style={{ marginTop: sp.lg }}><Notice>Plan changes and payment methods will be available once online billing is switched on. Nothing is charged today.</Notice></View>
      </>}
    </Page>
  );
}
