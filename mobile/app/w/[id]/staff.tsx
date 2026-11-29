import { useRouter } from "expo-router";
import { Mail, UserPlus, UserRound } from "lucide-react-native";
import { useState } from "react";
import { Alert, Switch, Text, View } from "react-native";
import { Chips, Label } from "../../../src/components/forms";
import { Avatar, Badge, Button, Card, EmptyState, Input, Loading, Notice, Page, PageTitle, SectionLabel, sp } from "../../../src/components/biz";
import { RemoveProfessional } from "../../../src/components/RemoveProfessional";
import { formatManilaDateTime, normalizePHMobile } from "../../../src/config/locale";
import {
  PERMISSION_LABELS, fetchBusinessAppointments, fetchBusinessServices, fetchFormerProfessionals, fetchPendingInvitations, fetchStaffServiceIds, fetchTeam, fetchUnlinkedProfessionals,
  inviteStaff, removeMemberAccess, removeTeamMember, revokeInvitation, setMemberAccess, setStaffServices, type TeamMember,
} from "../../../src/lib/data";
import { fetchStaffExtras } from "../../../src/lib/directory";
import { useAuth } from "../../../src/lib/auth";
import { useAsync } from "../../../src/lib/hooks";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { c } from "../../../src/theme";

const GRANTABLE = Object.keys(PERMISSION_LABELS);
void removeMemberAccess;

function MemberCard({ m, extra, upcoming, reload }: { m: TeamMember; extra?: { services: string[]; availability: string }; upcoming: number; reload: () => void }) {
  const { ws, can } = useWorkspace();
  const router = useRouter();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [perms, setPerms] = useState<string[]>(m.permissions);
  const [role, setRole] = useState<"manager" | "staff">(m.role === "manager" ? "manager" : "staff");
  const [svcIds, setSvcIds] = useState<string[]>();
  const services = useAsync(() => (open ? fetchBusinessServices(ws.business_id) : Promise.resolve([])), [open]);
  const self = m.user_id === session?.user.id;
  const editable = !self && m.role !== "owner" && (ws.role === "owner" || (m.role === "staff" && can("manage_staff")));
  const name = m.full_name || m.staff_name || m.email;

  async function toggleOpen() { setOpen(!open); if (!open && m.staff_id && !svcIds) setSvcIds(await fetchStaffServiceIds(m.staff_id)); }
  async function saveAccess() {
    const r = await setMemberAccess(ws.business_id, m.user_id, role, perms);
    if (r.error) return Alert.alert("Couldn't update access", r.error.message.replace(/^.*?:\s*/, ""));
    if (m.staff_id && svcIds) await setStaffServices(m.staff_id, svcIds);
    Alert.alert("Saved", "Access updated. They've been notified."); reload();
  }
  function startRemoval() {
    if (m.staff_id) return router.push({ pathname: "/staff-remove/[id]", params: { id: ws.business_id, staff: m.staff_id } });
    Alert.alert("Remove access?", "They lose the workspace immediately. Past records are kept.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: async () => {
      const r = await removeTeamMember(ws.business_id, m.user_id);
      if (r.error) Alert.alert("Couldn't remove", r.error.message.replace(/^.*?:\s*/, "")); else reload(); } }]);
  }

  return (
    <Card padded={false} style={{ marginBottom: sp.sm }}>
      <View style={{ padding: sp.lg }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp.md }}>
          <Avatar name={name} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }} numberOfLines={1}>{name}{self ? " (you)" : ""}</Text>
            <Text style={{ fontSize: 12, color: c.stone, textTransform: "capitalize" }} numberOfLines={1}>{m.role}{m.staff_id ? " · bookable" : ""}</Text>
          </View>
          <Badge label={m.is_active ? "Active" : "Inactive"} tone={m.is_active ? "success" : "neutral"} />
        </View>
        {m.staff_id ? (
          <View style={{ marginTop: sp.md, gap: 4 }}>
            <Text style={{ fontSize: 12, color: c.stone }}>Services: <Text style={{ color: c.ink }}>{extra?.services.length ? extra.services.join(", ") : "None assigned"}</Text></Text>
            <Text style={{ fontSize: 12, color: c.stone }}>Availability: <Text style={{ color: c.ink }}>{extra?.availability ?? "—"}</Text></Text>
            <Text style={{ fontSize: 12, color: c.stone }}>Upcoming appointments: <Text style={{ color: c.ink }}>{upcoming}</Text></Text>
          </View>) : null}
        <View style={{ marginTop: sp.md, alignItems: "flex-start" }}><Button size="sm" variant="secondary" title={open ? "Close" : "Manage"} onPress={toggleOpen} /></View>
      </View>
      {open && <View style={{ padding: sp.lg, borderTopWidth: 1, borderColor: c.line }}>
        {!editable ? <Text style={{ color: c.stone }}>{m.role === "owner" ? "The owner has full access." : self ? "You can't change your own access." : "Only the owner can change a manager's access."}</Text> : <>
          {ws.role === "owner" && <><Label>Role</Label><Chips options={[{ value: "staff", label: "Staff member" }, { value: "manager", label: "Manager" }]} value={role} onChange={(v) => setRole(v as "manager" | "staff")} /></>}
          <Label>Extra permissions</Label>
          <Text style={{ fontSize: 12, color: c.stone, marginBottom: 6 }}>On top of the role&apos;s defaults. You can only grant what you hold. Billing and ownership are never grantable.</Text>
          {GRANTABLE.filter((p) => ws.permissions.includes(p)).map((p) => (
            <View key={p} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <Switch value={perms.includes(p)} onValueChange={(v) => setPerms(v ? [...perms, p] : perms.filter((x) => x !== p))} /><Text style={{ marginLeft: 10, flex: 1, fontSize: 13 }}>{PERMISSION_LABELS[p]}</Text></View>))}
          {m.staff_id && <><Label>Services they can perform</Label>
            <Chips multi options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} value={svcIds} onChange={(v) => setSvcIds((cur) => (cur ?? []).includes(v) ? (cur ?? []).filter((x) => x !== v) : [...(cur ?? []), v])} /></>}
          <View style={{ gap: sp.sm, marginTop: sp.md }}>
            <Button title="Save access" onPress={saveAccess} />
            <Button title="Remove staff member" variant="danger" onPress={startRemoval} />
          </View>
        </>}
      </View>}
    </Card>
  );
}

export default function StaffScreen() {
  const { ws } = useWorkspace();
  const bid = ws.business_id;
  const team = useAsync(() => fetchTeam(bid), [bid]);
  const invites = useAsync(() => fetchPendingInvitations(bid), [bid]);
  const services = useAsync(() => fetchBusinessServices(bid), [bid]);
  const unlinked = useAsync(() => fetchUnlinkedProfessionals(bid), [bid]);
  const former = useAsync(() => fetchFormerProfessionals(bid), [bid]);
  const ids = (team.data ?? []).map((m) => m.staff_id).filter(Boolean) as string[];
  const extras = useAsync(() => fetchStaffExtras(ids), [ids.join(",")]);
  const appts = useAsync(() => fetchBusinessAppointments(bid, new Date().toISOString(), new Date(Date.now() + 365 * 86400000).toISOString()), [bid]);
  const upcoming = (sid: string | null) => !sid ? 0 : (appts.data ?? []).filter((a) => a.staff_id === sid && (a.status === "confirmed" || a.status === "pending_payment")).length;

  const [show, setShow] = useState(false);
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"manager" | "staff">("staff");
  const [perms, setPerms] = useState<string[]>([]); const [svc, setSvc] = useState<string[]>([]); const [prof, setProf] = useState(true);
  const [msg, setMsg] = useState<{ kind: "info" | "error"; text: string }>();

  async function send() {
    if (!name.trim()) return setMsg({ kind: "error", text: "Enter their name." });
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMsg({ kind: "error", text: "Enter a valid email." });
    const p = phone.trim() ? normalizePHMobile(phone) : "";
    if (phone.trim() && !p) return setMsg({ kind: "error", text: "Enter a valid Philippine mobile number." });
    const r = await inviteStaff({ businessId: bid, name: name.trim(), email: email.trim(), phone: p ?? "", role, permissions: perms, serviceIds: svc, professional: prof });
    if (r.error) return setMsg({ kind: "error", text: r.error });
    setMsg({ kind: "info", text: "Invitation sent. If they already have a HYGIEIA account they're notified in the app; otherwise ask them to register with this email, then open Account, Invitations." });
    setName(""); setEmail(""); setPhone(""); setPerms([]); setSvc([]); invites.reload(); setShow(false);
  }
  const reloadAll = () => { team.reload(); invites.reload(); unlinked.reload(); };

  return (
    <Page>
      <PageTitle title="Staff" subtitle="Everyone signs in with their own HYGIEIA account. No shared logins." right={<Button size="sm" icon={UserPlus} title="Invite" onPress={() => setShow(!show)} />} />
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}

      {show && (
        <Card style={{ marginBottom: sp.lg }}>
          <SectionLabel>Invite a team member</SectionLabel>
          <Input label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
          <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          <Input label="Mobile (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0917 123 4567" />
          {ws.role === "owner" && <><Label>Role</Label><Chips options={[{ value: "staff", label: "Staff member" }, { value: "manager", label: "Manager" }]} value={role} onChange={(v) => setRole(v as "manager" | "staff")} /></>}
          <View style={{ flexDirection: "row", alignItems: "center", marginVertical: sp.sm }}><Switch value={prof} onValueChange={setProf} /><Text style={{ marginLeft: 10, flex: 1, fontSize: 13 }}>Customers can book them</Text></View>
          {prof && (services.data ?? []).length > 0 && <><Label>Services they perform</Label><Chips multi options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={(v) => setSvc((cur) => cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v])} /></>}
          <Label>Extra permissions (optional)</Label>
          {GRANTABLE.filter((p) => ws.permissions.includes(p)).map((p) => (
            <View key={p} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 3 }}><Switch value={perms.includes(p)} onValueChange={(v) => setPerms(v ? [...perms, p] : perms.filter((x) => x !== p))} /><Text style={{ marginLeft: 10, flex: 1, fontSize: 13 }}>{PERMISSION_LABELS[p]}</Text></View>))}
          <View style={{ marginTop: sp.md }}><Button title="Send invitation" icon={Mail} onPress={send} /></View>
          <Text style={{ fontSize: 12, color: c.stone, marginTop: sp.sm }}>Invitations last 7 days. How many professionals you can add depends on your plan.</Text>
        </Card>)}

      <SectionLabel>Team</SectionLabel>
      {team.loading && !team.data ? <Loading /> : (team.data ?? []).length === 0 ? <EmptyState icon={UserRound} title="No team members" /> :
        (team.data ?? []).map((m) => <MemberCard key={m.user_id} m={m} extra={m.staff_id ? extras.data?.[m.staff_id] : undefined} upcoming={upcoming(m.staff_id)} reload={reloadAll} />)}

      {(unlinked.data ?? []).length > 0 && <View style={{ marginTop: sp.lg }}>
        <SectionLabel>Professionals without an app account</SectionLabel>
        {(unlinked.data ?? []).map((p) => (
          <Card key={p.id} style={{ marginBottom: sp.sm }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>{p.display_name}</Text>
            <Text style={{ fontSize: 12, color: c.stone, marginBottom: sp.sm }}>{p.is_active ? "Bookable, no sign-in" : "Waiting for them to accept the invitation"}</Text>
            <RemoveProfessional staffId={p.id} name={p.display_name} businessId={bid} onDone={reloadAll} />
          </Card>))}
      </View>}

      {(invites.data ?? []).length > 0 && <View style={{ marginTop: sp.lg }}>
        <SectionLabel>Pending invitations</SectionLabel>
        {(invites.data ?? []).map((i) => (
          <Card key={i.id} style={{ marginBottom: sp.sm, flexDirection: "row", alignItems: "center", gap: sp.md }}>
            <View style={{ flex: 1 }}><Text style={{ fontSize: 14, color: c.ink }}>{i.invitee_name} <Text style={{ color: c.stone, textTransform: "capitalize" }}>({i.role})</Text></Text><Text style={{ fontSize: 12, color: c.stone }}>{i.email}</Text></View>
            <Button size="sm" variant="secondary" title="Revoke" onPress={async () => { await revokeInvitation(i.id); invites.reload(); }} />
          </Card>))}
      </View>}

      {(former.data ?? []).length > 0 && <View style={{ marginTop: sp.lg }}>
        <SectionLabel>Former team members</SectionLabel>
        {(former.data ?? []).map((f) => (
          <Card key={f.id} style={{ marginBottom: sp.sm, flexDirection: "row", alignItems: "center", gap: sp.md }}>
            <Avatar name={f.display_name} size={36} />
            <View style={{ flex: 1 }}><Text style={{ fontSize: 14, color: c.ink }}>{f.display_name}</Text><Text style={{ fontSize: 12, color: c.stone }}>Removed {formatManilaDateTime(f.removed_at).split(",").slice(0, 2).join(",")}. Past bookings are kept.</Text></View>
            <Badge label="Removed" />
          </Card>))}
      </View>}
    </Page>
  );
}
