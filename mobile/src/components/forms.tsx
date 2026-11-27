import { Pressable, Switch, Text, TextInput, View } from "react-native";
import { c } from "../theme";

export function Chips<T extends string>({ options, value, onChange, multi = false }: {
  options: { value: T; label: string }[]; value: T | T[] | null | undefined; onChange: (v: T) => void; multi?: boolean;
}) {
  const sel = (v: T) => (multi ? (value as T[] | undefined)?.includes(v) : value === v);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 8 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: !!sel(o.value) }}
          style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderWidth: 1, borderColor: sel(o.value) ? c.ink : c.line, backgroundColor: sel(o.value) ? c.ink : c.paper, marginRight: 8, marginBottom: 8 }}>
          <Text style={{ color: sel(o.value) ? c.ivory : c.ink, fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const Label = ({ children }: { children: string }) => (
  <Text style={{ fontSize: 11, letterSpacing: 2.2, color: c.stone, marginBottom: 8, marginTop: 4 }}>{children.toUpperCase()}</Text>
);

export function Check({ value, onChange, children }: { value: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", marginVertical: 8 }}>
      <Switch value={value} onValueChange={onChange} />
      <Text style={{ flex: 1, marginLeft: 10, lineHeight: 20, color: c.ink }}>{children}</Text>
    </View>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export type DayHoursRow = { weekday: number; opens: string | null; closes: string | null; is_closed: boolean };
export const defaultHours = (): DayHoursRow[] => Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: "09:00", closes: "18:00", is_closed: weekday === 0 }));
export const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function HoursEditor({ hours, onChange }: { hours: { weekday: number; opens: string | null; closes: string | null; is_closed: boolean }[]; onChange: (h: typeof hours) => void }) {
  const set = (i: number, patch: Partial<(typeof hours)[number]>) => onChange(hours.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const box = { borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, width: 66, height: 38, textAlign: "center" as const };
  return (
    <View>
      {hours.map((h, i) => (
        <View key={h.weekday} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <Text style={{ width: 40 }}>{DAYS[h.weekday].slice(0, 3)}</Text>
          <Switch value={!h.is_closed} onValueChange={(v) => set(i, { is_closed: !v })} />
          {h.is_closed ? <Text style={{ color: c.stone }}>Closed</Text> : (
            <>
              <TextInput value={h.opens ?? ""} onChangeText={(v) => set(i, { opens: v })} placeholder="09:00" style={box} />
              <Text>–</Text>
              <TextInput value={h.closes ?? ""} onChangeText={(v) => set(i, { closes: v })} placeholder="18:00" style={box} />
            </>
          )}
        </View>
      ))}
      <Text style={{ fontSize: 12, color: c.stone }}>24-hour time, Philippine time (e.g. 09:00 – 18:00).</Text>
    </View>
  );
}
