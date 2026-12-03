import { useRouter } from "expo-router";
import { Ban, CalendarClock, CalendarOff, ClipboardList, Bell, Send } from "lucide-react-native";
import { useState } from "react";
import { Button, Card, Group, Input, Notice, Page, PageTitle, Row, SectionLabel, sp } from "../../../src/components/biz";
import { postAnnouncement } from "../../../src/lib/data";
import { useWorkspace } from "../../../src/lib/workspace-context";
import { View } from "react-native";

export default function SettingsScreen() {
  const { ws, can } = useWorkspace();
  const router = useRouter();
  const go = (p: string) => router.navigate(`/w/${ws.business_id}/${p}` as never);
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const items = [
    can("manage_business_settings") && { icon: ClipboardList, title: "Booking rules & deposits", sub: "Notice, cancellation, reschedule, deposits", seg: "rules" },
    (can("manage_staff_schedules") || can("manage_business_settings")) && { icon: CalendarClock, title: "Employee schedules", sub: "Working hours and breaks", seg: "schedules" },
    (can("manage_business_settings") || can("manage_staff_schedules")) && { icon: Ban, title: "Blocked dates & holidays", sub: "Close the business or a professional", seg: "blocked" },
    can("approve_time_off") && { icon: CalendarOff, title: "Time-off requests", sub: "Approve or reject", seg: "time-off" },
  ].filter(Boolean) as { icon: typeof Ban; title: string; sub: string; seg: string }[];
  return (
    <Page>
      <PageTitle title="Settings" subtitle="Booking rules, availability and team messages" />
      <Group>{items.map((it, i) => <Row key={it.seg} icon={it.icon} title={it.title} subtitle={it.sub} last={i === items.length - 1} onPress={() => go(it.seg)} />)}</Group>
      <View style={{ marginTop: sp.lg }} />
      <Group><Row icon={Bell} title="Notifications" onPress={() => router.push("/notifications")} last /></Group>
      {can("manage_business_settings") && (
        <Card style={{ marginTop: sp.lg }}>
          <SectionLabel>Announce to the team</SectionLabel>
          <Input label="Title" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
          <Input label="Message" value={body} onChangeText={setBody} multiline autoCapitalize="sentences" />
          {msg ? <Notice kind={msg.ok ? "success" : "error"}>{msg.text}</Notice> : null}
          <Button title="Send announcement" icon={Send} variant="secondary" disabled={!title.trim() || !body.trim()} onPress={async () => {
            const r = await postAnnouncement(ws.business_id, title.trim(), body.trim());
            setMsg(r.error ? { ok: false, text: r.error.message.replace(/^.*?:\s*/, "") } : { ok: true, text: `Sent to ${r.data} team member(s).` });
            if (!r.error) { setTitle(""); setBody(""); } }} />
        </Card>)}
    </Page>
  );
}
