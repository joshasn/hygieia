import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { Button, Display, Eyebrow, Notice, Photo } from "../../src/components/ui";
import { CATEGORIES } from "../../src/config/site";
import { LOCALE, formatPHP } from "../../src/config/locale";
import { SAMPLE_REVIEWS, getSampleBusiness, minPrice } from "../../src/lib/sample-data";
import { c } from "../../src/theme";

export default function BusinessProfile() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const b = getSampleBusiness(String(slug));
  if (!b) return <View style={{ padding: 24 }}><Text>Business not found.</Text></View>;
  const cat = CATEGORIES.find((x) => x.slug === b.category)?.name;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      <Stack.Screen options={{ title: "" }} />
      <Photo seed={2} height={240} label="Cover image" />
      <View style={{ padding: 20 }}>
        <Eyebrow>{`${cat} · ${b.city}`}</Eyebrow>
        <Display size={38}>{b.name}</Display>
        <Text style={{ color: c.stone, marginTop: 8 }}>{b.tagline}</Text>
        <Text style={{ marginTop: 10, fontSize: 13 }}>★ {b.rating.toFixed(1)} <Text style={{ color: c.stone }}>· {b.reviews} reviews · {b.barangay}</Text></Text>
        <Notice>UI preview. This is a fictional sample listing — not a real or verified business.</Notice>
        <Text style={{ lineHeight: 22, color: c.ink }}>{b.about}</Text>

        <View style={{ height: 36 }} />
        <Display size={26}>Portfolio</Display>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => <View key={i} style={{ width: "32%" }}><Photo seed={i} height={110} label="" /></View>)}
        </View>

        <View style={{ height: 36 }} />
        <Display size={26}>Services & prices</Display>
        <View style={{ marginTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          {b.services.map((s) => (
            <View key={s.name} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 16, borderBottomWidth: 1, borderColor: c.line }}>
              <View><Text style={{ fontSize: 15 }}>{s.name}</Text><Text style={{ fontSize: 12, color: c.stone }}>{s.minutes} min</Text></View>
              <Text style={{ fontSize: 15 }}>{formatPHP(s.priceMinor)}</Text>
            </View>
          ))}
        </View>

        <View style={{ height: 36 }} />
        <Eyebrow>By this business</Eyebrow>
        <Display size={26}>Inspiration</Display>
        {b.inspiration.map((g, gi) => (
          <View key={g.category} style={{ marginTop: 16 }}>
            <Text style={{ fontSize: 13, marginBottom: 8 }}>{g.category}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {g.styles.map((st, i) => (
                <View key={st} style={{ width: 130, marginRight: 10 }}><Photo seed={gi * 3 + i} height={170} label="" /><Text style={{ fontSize: 12, color: c.stone, marginTop: 6 }}>{st}</Text></View>
              ))}
            </ScrollView>
          </View>
        ))}

        <View style={{ height: 36 }} />
        <Display size={26}>Reviews</Display>
        {SAMPLE_REVIEWS.map((r, i) => (
          <View key={i} style={{ paddingVertical: 16, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ fontSize: 13 }}>{"★".repeat(r.rating)} <Text style={{ color: c.stone }}>· {r.author}</Text></Text>
            <Text style={{ marginTop: 6, lineHeight: 21 }}>{r.body}</Text>
          </View>
        ))}

        <View style={{ height: 28 }} />
        <Text style={{ fontSize: 13, color: c.stone, marginBottom: 10 }}>From {formatPHP(minPrice(b))} · times in {LOCALE.timezone}</Text>
        <Button title="Booking opens in Phase 2" disabled />
        <Text style={{ fontSize: 12, color: c.stone, marginTop: 8 }}>No appointment is created and nothing is confirmed.</Text>
      </View>
    </ScrollView>
  );
}
