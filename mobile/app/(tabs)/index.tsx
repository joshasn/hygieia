import { Link, useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WorkspaceSelector } from "../../src/components/WorkspaceSelector";
import { BusinessCard } from "../../src/components/BusinessCard";
import { Display, Eyebrow, Notice, Photo } from "../../src/components/ui";
import { CATEGORIES, SITE } from "../../src/config/site";
import { fetchListings } from "../../src/lib/data";
import { useAsync } from "../../src/lib/hooks";
import { c, serif } from "../../src/theme";

export default function Home() {
  const router = useRouter();
  const { data } = useAsync(fetchListings, []);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <Text style={{ fontFamily: serif, fontSize: 22, letterSpacing: 7, color: c.ink, textAlign: "center", paddingTop: 16, paddingBottom: 12 }}>{SITE.name}</Text>
        <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}><WorkspaceSelector label="Customer Mode" caption="Switch workspace" /></View>
        <View>
          <Photo seed={4} height={380} label="Hero photography — placeholder" />
          <View style={{ position: "absolute", left: 20, right: 20, bottom: 24 }}>
            <Text style={{ fontFamily: serif, fontSize: 44, lineHeight: 46, color: "#fff" }}>{SITE.tagline}</Text>
            <Pressable onPress={() => router.push("/discover")} style={{ marginTop: 16, backgroundColor: c.paper, height: 50, justifyContent: "center", paddingHorizontal: 16 }}>
              <Text style={{ color: c.stone }}>Search a business or service</Text>
            </Pressable>
          </View>
        </View>

        <Pressable onPress={() => router.navigate("/studio")} accessibilityRole="button" style={{ marginHorizontal: 20, marginTop: 20, padding: 20, backgroundColor: c.ink }}>
          <Text style={{ fontSize: 11, letterSpacing: 2.2, color: "rgba(250,247,242,0.7)" }}>HYGIEIA AI STUDIO</Text>
          <Text style={{ fontFamily: serif, fontSize: 24, color: c.ivory, marginTop: 6 }}>Discover the look that feels like you.</Text>
          <Text style={{ color: "rgba(250,247,242,0.75)", marginTop: 6 }}>Create original nail design concepts with AI →</Text>
        </Pressable>
        <View style={{ padding: 20 }}>
          <Eyebrow>Explore</Eyebrow>
          <Display size={28}>Categories</Display>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
          {CATEGORIES.map((cat, i) => (
            <Link key={cat.slug} href={{ pathname: "/discover", params: { category: cat.slug } }} asChild>
              <Pressable style={{ width: 130 }}>
                <Photo seed={i} height={170} label="" />
                <Text style={{ fontFamily: serif, fontSize: 18, marginTop: 8, color: c.ink }}>{cat.name}</Text>
                <Text style={{ fontSize: 11, color: c.stone }}>{cat.blurb}</Text>
              </Pressable>
            </Link>
          ))}
        </ScrollView>

        <View style={{ padding: 20, paddingTop: 36 }}>
          <Eyebrow>Featured</Eyebrow>
          <Display size={28}>Professionals</Display>
          {data?.source === "sample" && <Notice>Fictional sample listings — the database isn&apos;t set up yet.</Notice>}
          {(data?.items ?? []).slice(0, 3).map((b, i) => <BusinessCard key={b.id} b={b} seed={i} />)}
          {data?.source === "live" && data.items.length === 0 && <Text style={{ color: c.stone, marginTop: 12 }}>No businesses are published yet.</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
