import { useCallback, useEffect, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { CATALOG, fetchBizOptions, setBizOption, type BizOption } from "../lib/preferences";
import { c } from "../theme";

const CATS = Object.values(CATALOG).filter((d) => d.fields.length > 0);

/** Which preference fields and choices customers see for a type of service. Turning a choice off only hides it from customers; nothing is promised by what stays on. */
export function PreferenceOptionsSettings({ businessId }: { businessId: string }) {
  const [cat, setCat] = useState(CATS[0].slug);
  const [opts, setOpts] = useState<BizOption[]>([]); const [err, setErr] = useState<string | null>(null);
  const def = CATALOG[cat];
  const load = useCallback(() => { fetchBizOptions(businessId, cat).then(setOpts); }, [businessId, cat]);
  useEffect(load, [load]);

  const get = (key: string) => opts.find((o) => o.field_key === key);
  const save = async (key: string, enabled: boolean, choices: string[], all: string[]) => {
    setErr(null);
    const next = choices.length === all.length ? [] : choices;          // everything on = no restriction
    setOpts((cur) => [...cur.filter((o) => o.field_key !== key), { field_key: key, enabled, choices: next }]);
    const e = await setBizOption(businessId, cat, key, enabled, next);
    if (e) { setErr(e); load(); }
  };

  return (
    <View>
      <Text style={{ fontSize: 13, color: c.stone, lineHeight: 19, marginBottom: 10 }}>Choose what customers can tell you before their appointment. They are optional for customers and never change a booking&apos;s price or time.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {CATS.map((d) => (
          <Pressable key={d.slug} onPress={() => setCat(d.slug)} accessibilityRole="button" accessibilityState={{ selected: cat === d.slug }}
            style={{ paddingHorizontal: 12, minHeight: 36, justifyContent: "center", borderRadius: 18, borderWidth: 1, borderColor: cat === d.slug ? c.sage : c.line, backgroundColor: cat === d.slug ? c.sage : c.ivory, marginRight: 8, marginBottom: 8 }}>
            <Text style={{ color: cat === d.slug ? c.ivory : c.ink, fontSize: 13 }}>{d.name}</Text>
          </Pressable>))}
      </View>
      {def.fields.map((f) => {
        const o = get(f.key), enabled = o?.enabled !== false, offered = o?.choices?.length ? o.choices : f.choices;
        return (
          <View key={f.key} style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: c.line }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: c.ink }}>{f.label}</Text>
              <Switch value={enabled} onValueChange={(v) => save(f.key, v, offered, f.choices)} accessibilityLabel={`Ask customers about ${f.label}`} />
            </View>
            {enabled && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
                {f.choices.map((ch) => {
                  const on = offered.includes(ch);
                  return (
                    <Pressable key={ch} onPress={() => { const n = on ? offered.filter((x) => x !== ch) : [...offered, ch]; if (n.length) save(f.key, true, f.choices.filter((x) => n.includes(x)), f.choices); }}
                      accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={{ paddingHorizontal: 12, minHeight: 34, justifyContent: "center", borderRadius: 17, borderWidth: 1, borderColor: on ? c.sage : c.line, backgroundColor: on ? c.sage : c.paper, marginRight: 6, marginBottom: 6 }}>
                      <Text style={{ color: on ? c.ivory : c.stone, fontSize: 12 }}>{ch}</Text>
                    </Pressable>);
                })}
              </View>)}
          </View>);
      })}
      {!!err && <Text accessibilityRole="alert" style={{ color: c.danger, fontSize: 13, marginTop: 8 }}>{err}</Text>}
    </View>);
}
