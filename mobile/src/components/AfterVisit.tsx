import { useEffect, useState } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "./ui";
import { fetchFavoriteIds, setFavorite, type Booking } from "../lib/data";
import { fetchPreferences, fetchServiceCategory } from "../lib/preferences";
import { canBookAgain, canReview, fetchMyReview, saveLookToMyStyle, submitReview } from "../lib/history";
import { useAsync } from "../lib/hooks";
import { c } from "../theme";

/** What a customer can do after a completed appointment. Everything here acts only on their own booking. */
export function AfterVisit({ b, userId }: { b: Booking; userId: string }) {
  const router = useRouter();
  const [fav, setFav] = useState(false);
  const review = useAsync(() => fetchMyReview(b.id), [b.id]);
  const [rating, setRating] = useState(0); const [body, setBody] = useState(""); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { fetchFavoriteIds(userId).then((s) => setFav(s.has(b.business_id))); }, [userId, b.business_id]);
  if (!canBookAgain(b.status)) return null;
  const slug = b.business?.slug;

  async function toggleFav() { const next = !fav; setFav(next); const { error } = await setFavorite(userId, b.business_id, next); if (error) setFav(!next); }
  async function saveLook() {
    setBusy(true);
    const [prefs, cat] = await Promise.all([fetchPreferences(b.id), b.service_id ? fetchServiceCategory(b.service_id) : Promise.resolve("other")]);
    const r = await saveLookToMyStyle(cat, prefs); setBusy(false);
    Alert.alert(r.ok ? "Saved to My Style" : "Couldn't save", r.ok ? "This look's styles and details were added to My Style." : r.error);
  }
  async function similar() {
    const [prefs, cat] = await Promise.all([fetchPreferences(b.id), b.service_id ? fetchServiceCategory(b.service_id) : Promise.resolve("other")]);
    router.push({ pathname: "/match", params: { category: cat, terms: (prefs?.styles ?? []).join(",") } });
  }
  async function send() {
    if (!rating) return Alert.alert("Choose a rating", "Tap the stars first.");
    setBusy(true); const r = await submitReview(b.id, rating, body); setBusy(false);
    if (!r.ok) return Alert.alert("Couldn't post your review", r.error);
    setOpen(false); review.reload();
  }
  const mine = review.data;

  return (
    <View style={{ marginTop: 16 }}>
      <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone, marginBottom: 8 }}>AFTER YOUR VISIT</Text>
      <View style={{ gap: 10 }}>
        {slug && b.service_id && <Button title="Book again" onPress={() => router.push({ pathname: "/book/[slug]", params: { slug, service: b.service_id!, again: b.id } })} />}
        <Button title={busy ? "Saving…" : "Save this look to My Style"} variant="secondary" onPress={saveLook} disabled={busy} />
        <Button title="Find similar styles" variant="secondary" onPress={similar} />
        <Button title={fav ? "Saved to favourites ✓" : "Favourite this business"} variant="secondary" onPress={toggleFav} />
      </View>
      <Text style={{ fontSize: 12, color: c.stone, lineHeight: 18, marginTop: 8 }}>Book again starts a new booking with your earlier preferences. Prices, professionals and times are checked fresh.</Text>

      {mine ? (
        <View style={{ marginTop: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14 }}>
          <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone }}>YOUR REVIEW</Text>
          <Text style={{ fontSize: 18, marginTop: 4 }}>{"★".repeat(mine.rating)}{"☆".repeat(5 - mine.rating)}</Text>
          {!!mine.body && <Text style={{ marginTop: 4, lineHeight: 20 }}>{mine.body}</Text>}
        </View>
      ) : canReview(b.status, false) && !review.loading && (
        open ? (
          <View style={{ marginTop: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, padding: 14 }}>
            <Text style={{ fontSize: 11, letterSpacing: 2, color: c.stone }}>HOW WAS IT?</Text>
            <View style={{ flexDirection: "row", marginVertical: 8 }}>
              {[1, 2, 3, 4, 5].map((n) => <Pressable key={n} onPress={() => setRating(n)} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? "s" : ""}`} style={{ padding: 6 }}><Text style={{ fontSize: 28, color: n <= rating ? c.gold : c.line }}>★</Text></Pressable>)}
            </View>
            <TextInput value={body} onChangeText={setBody} multiline maxLength={1000} placeholder="Tell others about your visit (optional)" placeholderTextColor={c.stone}
              style={{ minHeight: 80, borderWidth: 1, borderColor: c.line, padding: 10, textAlignVertical: "top", color: c.ink }} />
            <View style={{ marginTop: 10 }}><Button title={busy ? "Posting…" : "Post review"} onPress={send} disabled={busy} /></View>
          </View>
        ) : <View style={{ marginTop: 12 }}><Button title="Leave a review" variant="secondary" onPress={() => setOpen(true)} /></View>)}
    </View>);
}
