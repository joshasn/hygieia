import { Text, View } from "react-native";
import { TONES } from "../theme";

/** Labelled tonal placeholder for photography (no gradient lib needed). Swap for <Image> when real photos exist. */
export function LinearGradientFallback({ seed = 0, height = 220, label = "Sample photo" }: { seed?: number; height?: number; label?: string }) {
  const [a, b] = TONES[seed % TONES.length];
  return (
    <View style={{ height, backgroundColor: a, justifyContent: "flex-end" }}>
      <View style={{ position: "absolute", right: 0, bottom: 0, left: "35%", top: "35%", backgroundColor: b, opacity: 0.55 }} />
      {label ? <Text style={{ fontSize: 10, letterSpacing: 1.6, color: "rgba(27,24,22,0.6)", margin: 10 }}>{label.toUpperCase()}</Text> : null}
    </View>
  );
}
