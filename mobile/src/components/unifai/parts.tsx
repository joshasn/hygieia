import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Image, Pressable, Text, View } from "react-native";
import { formatPHP } from "../../config/locale";
import { VERTICALS, verticalName, type UListing } from "../../lib/unifai";
import { serif, u } from "../../theme";

export const Wordmark = () => <Text style={{ fontSize: 18, fontWeight: "600", letterSpacing: 5, color: u.charcoal }} accessibilityRole="header">UNIFAI</Text>;
export const H1 = ({ children }: { children: React.ReactNode }) => <Text style={{ fontFamily: serif, fontSize: 32, lineHeight: 36, color: u.charcoal }}>{children}</Text>;
export const Card = ({ children, style }: { children: React.ReactNode; style?: object }) => <View style={[{ backgroundColor: u.card, borderWidth: 1, borderColor: u.edge, borderRadius: 16, padding: 16 }, style]}>{children}</View>;
export const Muted = ({ children, style }: { children: React.ReactNode; style?: object }) => <Text style={[{ fontSize: 13, color: u.muted, lineHeight: 18 }, style]}>{children}</Text>;
export const PrimaryButton = ({ title, onPress, disabled, busy }: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean }) => (
  <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled || busy} style={({ pressed }) => ({ height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: u.olive, opacity: pressed || disabled || busy ? 0.6 : 1 })}>
    <Text style={{ color: "#fff", fontWeight: "600", fontSize: 15 }}>{busy ? "Please wait…" : title}</Text>
  </Pressable>
);
export const Chip = ({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={onPress} style={{ paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: on ? u.olive : u.edge, backgroundColor: on ? u.olive : u.card }}>
    <Text style={{ fontSize: 13, color: on ? "#fff" : u.charcoal }}>{label}</Text>
  </Pressable>
);
export const Problem = ({ children }: { children: React.ReactNode }) => <Text accessibilityRole="alert" style={{ color: u.danger, fontSize: 13, lineHeight: 18 }}>{children}</Text>;
export const Empty = ({ children }: { children: React.ReactNode }) => <Text style={{ color: u.muted, fontSize: 14, paddingVertical: 24, textAlign: "center" }}>{children}</Text>;

export function CategoryTile({ id, count, onPress }: { id: (typeof VERTICALS)[number]["id"]; count?: number; onPress: () => void }) {
  const v = VERTICALS.find((x) => x.id === id)!;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flex: 1, minWidth: "46%" }}>
      <Card style={{ gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: u.oliveSoft, alignItems: "center", justifyContent: "center" }}><Ionicons name={v.icon} size={21} color={u.oliveDark} /></View>
        <Text style={{ fontWeight: "600", color: u.charcoal, fontSize: 15 }}>{v.name}</Text>
        <Muted>{id === "beauty" ? "Powered by HYGIEIA" : v.blurb}</Muted>
        {count !== undefined && <Muted style={{ fontSize: 12 }}>{count} {count === 1 ? "business" : "businesses"}</Muted>}
      </Card>
    </Pressable>
  );
}

/** Beauty businesses open the existing HYGIEIA profile (booking, portfolio, reviews); other verticals open the UNIFAI business screen. */
export function useOpenBusiness() {
  const router = useRouter();
  return (b: UListing) => b.vertical === "beauty" ? router.push({ pathname: "/b/[slug]", params: { slug: b.slug } }) : router.push({ pathname: "/u/[slug]", params: { slug: b.slug } });
}

export function ListingCard({ b }: { b: UListing }) {
  const open = useOpenBusiness();
  return (
    <Pressable accessibilityRole="button" onPress={() => open(b)} style={{ marginBottom: 14 }}>
      <Card style={{ padding: 0, overflow: "hidden" }}>
        <View style={{ height: 130, backgroundColor: u.oliveSoft, alignItems: "center", justifyContent: "center" }}>
          {b.cover ? <Image source={{ uri: b.cover }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : <Ionicons name={VERTICALS.find((x) => x.id === b.vertical)?.icon ?? "storefront-outline"} size={30} color={u.olive} />}
        </View>
        <View style={{ padding: 14 }}>
          <Muted style={{ fontSize: 12 }}>{verticalName(b.vertical)}{b.vertical === "beauty" ? " · HYGIEIA" : ""}</Muted>
          <Text style={{ fontFamily: serif, fontSize: 19, color: u.charcoal, marginTop: 2 }}>{b.name}</Text>
          <Muted style={{ marginTop: 4 }}>{b.tagline ?? b.description ?? ""}</Muted>
          <Muted style={{ marginTop: 8, fontSize: 12 }}>{[b.city, b.minPriceMinor > 0 ? `From ${formatPHP(b.minPriceMinor)}` : null].filter(Boolean).join(" · ")}</Muted>
        </View>
      </Card>
    </Pressable>
  );
}
