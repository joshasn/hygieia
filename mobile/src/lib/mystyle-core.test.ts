import test from "node:test";
import assert from "node:assert/strict";
import { styleFields, cleanStyle, emptyStyle, rankByTerms, styleHasContent, styleTerms, toggle } from "./mystyle-core.ts";

test("health and body fields are never offered as style details", () => {
  const fields = ["shape", "skin", "concern", "sensitivity", "avoid", "temperament", "pet", "finish"].map((key) => ({ key }));
  assert.deepEqual(styleFields(fields).map((f) => f.key), ["shape", "finish"]);
});
test("toggle respects the maximum", () => {
  assert.deepEqual(toggle(["a"], "b", 2), ["a", "b"]); assert.deepEqual(toggle(["a", "b"], "c", 2), ["a", "b"]); assert.deepEqual(toggle(["a", "b"], "a", 2), ["b"]);
});
test("cleanStyle drops unchosen categories and empty values", () => {
  const s = { ...emptyStyle(), categories: ["nails"], attributes: { nails: { shape: "almond", length: "", finish: [] as string[] }, hair: { length: "short" } } };
  assert.deepEqual(cleanStyle(s).attributes, { nails: { shape: "almond" } });
});
test("terms come only from what the customer chose, and not when personalization is off", () => {
  const s = { ...emptyStyle(), styles: ["Chrome"], colors: ["Burgundy"], attributes: { nails: { shape: "Almond", finish: ["Glossy"] } }, categories: ["nails"] };
  assert.deepEqual(styleTerms(s), ["chrome", "burgundy", "almond", "glossy"]);
  assert.deepEqual(styleTerms({ ...s, use_for_personalization: false }), []);
  assert.deepEqual(styleTerms(null), []);
});
test("ranking is stable and never drops items", () => {
  const items = [{ t: "plain" }, { t: "chrome almond" }, { t: "other" }, { t: "chrome" }];
  assert.deepEqual(rankByTerms(items, (i) => i.t, ["chrome", "almond"]).map((i) => i.t), ["chrome almond", "chrome", "plain", "other"]);
  assert.equal(rankByTerms(items, (i) => i.t, []), items);
});
test("content check", () => { assert.equal(styleHasContent(emptyStyle()), false); assert.equal(styleHasContent({ ...emptyStyle(), colors: ["pink"] }), true); });
