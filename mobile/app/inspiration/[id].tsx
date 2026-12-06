import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/lib/auth";
import { SaveSheet } from "../../src/components/SaveSheet";
import { ActivityIndicator, Dimensions, Image, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Display, Eyebrow, Notice } from "../../src/components/ui";
import { useAsync } from "../../src/lib/hooks";
import { Post, REPORT_REASONS, browsePosts, fetchPost, pesos, recordEvents, reportPost, similarPosts } from "../../src/lib/inspiration-browse";
import { ProCard, SectionError, useLoad } from "../../src/components/home/parts";
import { findProsForLook, pushRecent } from "../../src/lib/home";
import { c, serif } from "../../src/theme";

const W = Dimensions.get("window").width;

function Strip({ title, posts, onOpen }: { title: string; posts: Post[]; onOpen: (p: Post) => void }) {
  if (!posts.length) return null;
  return (
    <View style={{ marginTop: 28 }}>
      <Text style={{ fontFamily: serif, fontSize: 20, color: c.ink, marginBottom: 10 }}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
        {posts.map((p) => (
          <Pressable key={p.id} onPress={() => onOpen(p)} style={{ width: 130 }}>
            <Image source={{ uri: p.image_url }} style={{ width: 130, height: 170, borderRadius: 12, backgroundColor: c.sand }} />
            <Text style={{ fontSize: 12, color: c.ink, marginTop: 4 }} numberOfLines={1}>{p.title ?? p.business_name}</Text>
          </Pressable>))}
      </ScrollView>
    </View>);
}

/** Professionals who offer this kind of work. Matched by category and, where the post has been embedded, by how their published work looks. Never a promise that anyone can reproduce this exact design. */
function FindPros({ post }: { post: Post }) {
  const r = useLoad(() => findProsForLook(post), [post.id]);
  return (
    <View>
      <Text style={{ fontFamily: serif, fontSize: 22, color: c.ink }}>Professionals for this look</Text>
      <Text style={{ color: c.stone, fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 12 }}>
        {r.data?.byLook ? "Ranked by how similar their published work looks, then by rating." : "Matched by service category and rating. Visual matching isn&apos;t available for this post yet."} Prices are each business&apos;s own starting price. Results vary, and no business can guarantee an exact match.
      </Text>
      {r.loading ? <ActivityIndicator /> : r.error ? <SectionError message={r.error} onRetry={r.reload} /> : !r.data?.pros.length ? <Notice>No published professionals offer this kind of service yet.</Notice> : (
        <View style={{ gap: 12 }}>{r.data.pros.map((b, i) => <ProCard key={b.id} b={b} wide seed={i} />)}</View>)}
    </View>);
}

/** One published portfolio post. All content here is work published by the business named on it — never a customer upload or an outcome guarantee. */
export default function InspirationDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter(); const { session } = useAuth(); const [saving, setSaving] = useState(false);
  const q = useAsync(async () => {
    const post = await fetchPost(id);
    if (!post) return null;
    const [same, visual] = await Promise.all([
      browsePosts({ business: post.business_id, exclude: post.id, limit: 10 }),
      similarPosts(post.id, 30).catch(() => [] as Post[]),
    ]);
    // Visually similar work first (OpenCLIP); until a post has been embedded, fall back to the same category.
    const byLook = visual.filter((p) => p.business_id !== post.business_id).slice(0, 10);
    const similar = byLook.length ? byLook : post.category_slug
      ? (await browsePosts({ category: post.category_slug, exclude: post.id, limit: 30 })).filter((p) => p.business_id !== post.business_id).slice(0, 10) : [];
    return { post, same, similar, visual: byLook.length > 0 };
  }, [id]);
  const open = (p: Post) => router.push({ pathname: "/inspiration/[id]", params: { id: p.id } });
  const d = q.data;
  const [reporting, setReporting] = useState(false), [reportMsg, setReportMsg] = useState<string>();
  useEffect(() => { if (d?.post.id) { recordEvents([d.post.id], "view"); pushRecent(d.post); } }, [d?.post.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [finding, setFinding] = useState(false); const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null); const prosY = useRef(0);
  async function sendReport(reason: string) {
    if (!d) return;
    const err = await reportPost(d.post.id, reason);
    setReportMsg(err ?? "Thanks. We'll review this post."); setReporting(false);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.ivory }} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Inspiration", headerBackTitle: "Back" }} />
      {q.loading && !d ? <ActivityIndicator style={{ marginTop: 60 }} /> : !d ? (
        <View style={{ padding: 20 }}><Notice>This post isn't available any more. It may have been unpublished by the business.</Notice><Button title="Back to Inspiration" variant="secondary" onPress={() => router.back()} /></View>
      ) : (
        <ScrollView ref={scroller} contentContainerStyle={{ paddingBottom: 40 }}>
          <Image source={{ uri: d.post.image_url }} style={{ width: W, height: W * 1.2, backgroundColor: c.sand }} resizeMode="cover" />
          <View style={{ padding: 20 }}>
            <Eyebrow>{[d.post.parent_category_name, d.post.category_name].filter(Boolean).join(" · ") || "Portfolio work"}</Eyebrow>
            <Display size={28}>{d.post.title ?? d.post.style_name ?? "Style"}</Display>
            {!!(d.post.description || d.post.caption) && <Text style={{ color: c.stone, lineHeight: 21, marginTop: 8 }}>{d.post.description ?? d.post.caption}</Text>}
            {d.post.tags.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {d.post.tags.map((t) => <Text key={t} style={{ fontSize: 12, color: c.ink, backgroundColor: c.sand, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>#{t}</Text>)}</View>}

            <View style={{ backgroundColor: c.paper, borderWidth: 1, borderColor: c.line, borderRadius: 16, padding: 14, marginTop: 18 }}>
              <Text style={{ fontSize: 11, letterSpacing: 1, color: c.stone }}>PUBLISHED WORK BY</Text>
              <Pressable onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: d.post.business_slug } })}>
                <Text style={{ fontFamily: serif, fontSize: 20, color: c.ink, marginTop: 2 }}>{d.post.business_name}{d.post.business_verified ? "  ✓" : ""}</Text>
              </Pressable>
              {!!d.post.business_city && <Text style={{ color: c.stone, marginTop: 2 }}>{d.post.business_city}</Text>}
              {!!d.post.staff_name && <Text style={{ color: c.stone, marginTop: 2 }}>Artist: {d.post.staff_name}</Text>}
              {d.post.service_name ? (
                <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line }}>
                  <Text style={{ color: c.ink, fontWeight: "600" }}>{d.post.service_name}</Text>
                  <Text style={{ color: c.stone, marginTop: 2 }}>
                    {[d.post.service_price_minor != null ? pesos(d.post.service_price_minor) : null, d.post.service_duration_minutes ? `${d.post.service_duration_minutes} min` : null].filter(Boolean).join(" · ")}
                  </Text>
                </View>) : null}
            </View>

            <View style={{ marginTop: 16, gap: 10 }}>
              <Button title="Find a professional for this look" onPress={() => { setFinding(true); setTimeout(() => scroller.current?.scrollTo({ y: prosY.current, animated: true }), 250); }} />
              <Button title="Save to a board" variant="secondary" onPress={() => (session ? setSaving(true) : router.push("/login"))} />
              {d.post.service_name
                ? <Button title="Book this style" onPress={() => { recordEvents([d.post.id], "service_click"); router.push({ pathname: "/book/[slug]", params: { slug: d.post.business_slug, post: d.post.id, service: d.post.service_id ?? "" } }); }} />
                : <Button title="Browse this business's services" onPress={() => router.push({ pathname: "/b/[slug]", params: { slug: d.post.business_slug } })} />}
              <Button title="View business" variant="secondary" onPress={() => { recordEvents([d.post.id], "profile_click"); router.push({ pathname: "/b/[slug]", params: { slug: d.post.business_slug } }); }} />
            </View>
            <Text style={{ color: c.stone, fontSize: 12, marginTop: 12, lineHeight: 17 }}>Shown as an example of this business's published work. Results vary by client; the business can't guarantee an exact reproduction.</Text>

            <View style={{ marginTop: 10 }}>
              {reportMsg ? <Notice>{reportMsg}</Notice> : reporting ? (
                <View>
                  <Text style={{ fontSize: 12, color: c.stone, marginBottom: 6 }}>What's wrong with this post? The business won't see who reported it.</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {REPORT_REASONS.map((r) => <Pressable key={r.key} onPress={() => (session ? sendReport(r.key) : router.push("/login"))} style={{ borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, minHeight: 36, justifyContent: "center" }}><Text style={{ fontSize: 13 }}>{r.label}</Text></Pressable>)}
                  </View>
                </View>) : <Pressable onPress={() => setReporting(true)}><Text style={{ fontSize: 12, color: c.stone, textDecorationLine: "underline" }}>Report this post</Text></Pressable>}
            </View>

            {finding && <View onLayout={(e) => { prosY.current = e.nativeEvent.layout.y; }} style={{ marginTop: 28 }}><FindPros post={d.post} /></View>}
            <Strip title={`More from ${d.post.business_name}`} posts={d.same} onOpen={open} />
            <Strip title={d.visual ? "Similar styles (by look) from other businesses" : "More in this category from other businesses"} posts={d.similar} onOpen={open} />
          </View>
        </ScrollView>)}
      <SaveSheet target={saving && d ? { postId: d.post.id } : null} onClose={() => setSaving(false)} />
    </SafeAreaView>
  );
}
