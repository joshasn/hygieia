import { useRouter } from "expo-router";
import { ChevronsUpDown, Store, UserRound } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { Icon } from "./biz";
import { c } from "../theme";

/** "Where am I working?" control. The whole pill opens the Your Workspaces screen. `active` = "customer" or a business id. */
export function WorkspaceSelector({ label, caption, active = "customer", compact = false }: { label: string; caption?: string; active?: string; compact?: boolean }) {
  const router = useRouter();
  const business = active !== "customer";
  return (
    <Pressable onPress={() => router.push({ pathname: "/workspaces", params: { active } })} accessibilityRole="button" accessibilityLabel={`Workspace: ${label}. Switch workspace`} hitSlop={6}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: compact ? 40 : 48, paddingHorizontal: 12, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: pressed ? c.sand : c.paper })}>
      <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: c.sand, alignItems: "center", justifyContent: "center" }}><Icon as={business ? Store : UserRound} size={16} /></View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "600", color: c.ink }}>{label}</Text>
        {caption ? <Text numberOfLines={1} style={{ fontSize: 11, color: c.stone }}>{caption}</Text> : null}
      </View>
      <Icon as={ChevronsUpDown} size={16} color={c.stone} />
    </Pressable>
  );
}
