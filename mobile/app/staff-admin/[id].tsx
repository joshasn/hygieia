import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { Button, Display, Eyebrow, Input, Notice } from "../../src/components/ui";
import { Chips, Label } from "../../src/components/forms";
import { normalizePHMobile } from "../../src/config/locale";
import {
  PERMISSION_LABELS, fetchBusinessServices, fetchUnlinkedProfessionals, fetchPendingInvitations, fetchStaff, fetchStaffServiceIds, fetchTeam, inviteStaff, removeMemberAccess, revokeInvitation, setMemberAccess, setStaffServices, type TeamMember,
} from "../../src/lib/data";
import { useAuth } from "../../src/lib/auth";
import { useAsync } from "../../src/lib/hooks";
import { WorkspaceProvider, useWorkspace } from "../../src/lib/workspace-context";
import { RemoveProfessional } from "../../src/components/RemoveProfessional";
import { c } from "../../src/theme";

const GRANTABLE = Object.keys(PERMISSION_LABELS);

function MemberCard({ m, reload }: { m: TeamMember; reload: () => void }) {
  const { ws, can } = useWorkspace();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [perms, setPerms] = useState<string[]>(m.permissions);
  const [role, setRole] = useState<"manager" | "staff">(m.role === "manager" ? "manager" : "staff");
  const [svcIds, setSvcIds] = useState<string[]>();
  const [needsReassign, setNeedsReassign] = useState(false);
  const [target, setTarget] = useState<string>();
  const services = useAsync(() => (open ? fetchBusinessServices(ws.business_id) : Promise.resolve([])), [open]);
  const colleagues = useAsync(() => (needsReassign ? fetchStaff(ws.business_id) : Promise.resolve([])), [needsReassign]);
  const self = m.user_id === session?.user.id;
  const editable = !self && m.role !== "owner" && (ws.role === "owner" || (m.role === "staff" && can("manage_staff")));

  async function toggleOpen() {
    setOpen(!open);
    if (!open && m.staff_id && !svcIds) setSvcIds(await fetchStaffServiceIds(m.staff_id));
  }
  async function saveAccess() {
    const r = await setMemberAccess(ws.business_id, m.user_id, role, perms);
    if (r.error) return Alert.alert("Couldn't update access", r.error.message.replace(/^.*?:\s*/, ""));
    if (m.staff_id && svcIds) await setStaffServices(m.staff_id, svcIds);
    Alert.alert("Saved", "Access updated. They've been notified."); reload();
  }
  async function remove(reassignTo?: string) {
    const r = await removeMemberAccess(ws.business_id, m.user_id, reassignTo ?? null);
    if (r.error) {
      if (/upcoming appointments/i.test(r.error.message)) { setNeedsReassign(true); return; }
      return Alert.alert("Couldn't remove", r.error.message.replace(/^.*?:\s*/, ""));
    }
    setNeedsReassign(false); reload();
  }
  const myPerms = ws.permissions;

  return (
    <View style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, marginBottom: 10 }}>
      <Pressable onPress={toggleOpen} style={{ padding: 14 }}>
        <Text style={{ fontSize: 16 }}>{m.full_name || m.staff_name || m.email}{self ? " (you)" : ""}</Text>
        <Text style={{ fontSize: 12, color: c.stone, textTransform: "capitalize" }}>{m.role}{m.staff_id ? " · bookable professional" : ""} · {m.email}</Text>
      </Pressable>
      {open && <View style={{ padding: 14, borderTopWidth: 1, borderColor: c.line }}>
        {!editable ? <Text style={{ color: c.stone }}>{m.role === "owner" ? "The owner has full access." : self ? "You can't change your own access." : "Only the owner can change a manager's access."}</Text> : <>
          {ws.role === "owner" && <><Label>Role</Label><Chips options={[{ value: "staff", label: "Staff member" }, { value: "manager", label: "Manager" }]} value={role} onChange={(v) => setRole(v as "manager" | "staff")} /></>}
          <Label>Extra permissions</Label>
          <Text style={{ fontSize: 12, color: c.stone, marginBottom: 6 }}>On top of the role&apos;s defaults. You can only grant what you hold. Billing and ownership are never grantable.</Text>
          {GRANTABLE.filter((p) => myPerms.includes(p)).map((p) => (
            <View key={p} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <Switch value={perms.includes(p)} onValueChange={(v) => setPerms(v ? [...perms, p] : perms.filter((x) => x !== p))} /><Text style={{ marginLeft: 10, flex: 1, fontSize: 13 }}>{PERMISSION_LABELS[p]}</Text></View>))}
          {m.staff_id && <><Label>Services they can perform</Label>
            <Chips multi options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} value={svcIds} onChange={(v) => setSvcIds((cur) => (cur ?? []).includes(v) ? (cur ?? []).filter((x) => x !== v) : [...(cur ?? []), v])} /></>}
          <View style={{ gap: 8, marginTop: 8 }}>
            <Button title="Save access" onPress={saveAccess} />
            <Button title="Remove access" variant="secondary" onPress={() => Alert.alert("Remove access?", "They lose the workspace immediately. Past appointments and records are kept.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => remove() }])} />
          </View>
          {needsReassign && <View style={{ marginTop: 10 }}>
            <Notice kind="error">They have upcoming appointments. Choose a colleague to take them over.</Notice>
            <Chips options={(colleagues.data ?? []).filter((x) => x.id !== m.staff_id).map((x) => ({ value: x.id, label: x.display_name }))} value={target} onChange={setTarget} />
            {target && <Button title="Reassign and remove" onPress={() => remove(target)} />}
          </View>}
        </>}
      </View>}
    </View>
  );
}

function Screen() {
  const { ws } = useWorkspace();
  const bid = ws.business_id;
  const team = useAsync(() => fetchTeam(bid), [bid]);
  const invites = useAsync(() => fetchPendingInvitations(bid), [bid]);
  const services = useAsync(() => fetchBusinessServices(bid), [bid]);
  const unlinked = useAsync(() => fetchUnlinkedProfessionals(bid), [bid]);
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
    setMsg({ kind: "info", text: "Invitation sent. If they already have a HYGIEIA account they're notified in the app; otherwise ask them to register with this email, then open Account → Invitations." });
    setName(""); setEmail(""); setPhone(""); setPerms([]); setSvc([]); invites.reload();
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Staff management" }} />
      <Eyebrow>Team</Eyebrow>
      <Display size={28}>Staff management</Display>
      <Text style={{ color: c.stone, marginVertical: 10, lineHeight: 20 }}>Everyone signs in with their own HYGIEIA account — there are no shared logins. An account can work at several businesses and also be a customer.</Text>
      {msg && <Notice kind={msg.kind === "error" ? "error" : "info"}>{msg.text}</Notice>}

      <Label>Team</Label>
      {team.loading && !team.data ? <ActivityIndicator /> : (team.data ?? []).map((m) => <MemberCard key={m.user_id} m={m} reload={team.reload} />)}

      {(unlinked.data ?? []).length > 0 && <><Label>Professionals without an app account</Label>
        <Text style={{ fontSize: 12, color: c.stone, marginBottom: 8 }}>Bookable by customers but can&apos;t sign in. Includes invitations not yet accepted.</Text>
        {(unlinked.data ?? []).map((p) => (
          <View key={p.id} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14, marginBottom: 10 }}>
            <Text style={{ fontSize: 16 }}>{p.display_name}</Text>
            <Text style={{ fontSize: 12, color: c.stone }}>{p.is_active ? "Bookable professional" : "Waiting for them to accept the invitation"}</Text>
            <RemoveProfessional staffId={p.id} name={p.display_name} businessId={bid} onDone={() => { unlinked.reload(); team.reload(); invites.reload(); }} />
          </View>))}</>}

      {(invites.data ?? []).length > 0 && <><Label>Pending invitations</Label>
        {(invites.data ?? []).map((i) => (
          <View key={i.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line }}>
            <View style={{ flex: 1 }}><Text>{i.invitee_name} · <Text style={{ textTransform: "capitalize" }}>{i.role}</Text></Text><Text style={{ fontSize: 12, color: c.stone }}>{i.email}</Text></View>
            <Pressable onPress={async () => { await revokeInvitation(i.id); invites.reload(); }}><Text style={{ textDecorationLine: "underline" }}>Revoke</Text></Pressable>
          </View>))}</>}

      <Label>Invite a staff member</Label>
      <Input label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
      <Input label="Mobile (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0917 123 4567" />
      {ws.role === "owner" && <><Label>Role</Label><Chips options={[{ value: "staff", label: "Staff member" }, { value: "manager", label: "Manager" }]} value={role} onChange={(v) => setRole(v as "manager" | "staff")} /></>}
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}><Switch value={prof} onValueChange={setProf} /><Text style={{ marginLeft: 10, flex: 1 }}>Customers can book them (bookable professional)</Text></View>
      {prof && (services.data ?? []).length > 0 && <><Label>Services they perform</Label><Chips multi options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} value={svc} onChange={(v) => setSvc((cur) => cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v])} /></>}
      <Label>Extra permissions (optional)</Label>
      {GRANTABLE.filter((p) => ws.permissions.includes(p)).map((p) => (
        <View key={p} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 3 }}><Switch value={perms.includes(p)} onValueChange={(v) => setPerms(v ? [...perms, p] : perms.filter((x) => x !== p))} /><Text style={{ marginLeft: 10, flex: 1, fontSize: 13 }}>{PERMISSION_LABELS[p]}</Text></View>))}
      <View style={{ height: 10 }} />
      <Button title="Send invitation" onPress={send} />
      <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>Invitations last 7 days. How many professionals you can add depends on your plan.</Text>
    </ScrollView>
  );
}

export default function StaffAdmin() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WorkspaceProvider businessId={String(id)}><Screen /></WorkspaceProvider>;
}
