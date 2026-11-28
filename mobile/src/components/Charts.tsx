import { Text, View } from "react-native";
import { c } from "../theme";

/** Minimal bar chart from real values. Labels are week-ending dates supplied by the caller. */
export function BarChart({ values, labels, format = (n: number) => String(n), height = 96 }: { values: number[]; labels: string[]; format?: (n: number) => string; height?: number }) {
  const max = Math.max(...values, 1);
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height, gap: 6 }}>
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height }}>
            <Text style={{ fontSize: 10, color: c.stone, marginBottom: 2 }} numberOfLines={1}>{v > 0 ? format(v) : ""}</Text>
            <View style={{ width: "100%", height: Math.max((v / max) * (height - 16), v > 0 ? 3 : 1), backgroundColor: v > 0 ? c.ink : c.line, borderRadius: 2 }} />
          </View>))}
      </View>
      <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
        {labels.map((l, i) => <Text key={i} style={{ flex: 1, textAlign: "center", fontSize: 10, color: c.stone }}>{l}</Text>)}
      </View>
    </View>
  );
}
