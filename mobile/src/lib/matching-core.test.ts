import test from "node:test";
import assert from "node:assert/strict";
import { durationLabel, reasonLabels, termsFromPreferences } from "./matching-core.ts";

test("reason labels are ordered and never promise a result", () => {
  assert.deepEqual(reasonLabels(["offers_service", "matching_category", "similar_style", "relevant_portfolio"]), ["Similar style", "Relevant portfolio", "Offers this service", "Matching category"]);
  assert.deepEqual(reasonLabels(["similar_look", "x"]), ["Similar look"]);
  assert.equal(reasonLabels(["similar_look", "similar_style", "relevant_portfolio", "offers_service", "matching_category"], 2).length, 2);
  for (const l of reasonLabels(["similar_look", "similar_style", "matching_category", "relevant_portfolio", "offers_service"])) assert.doesNotMatch(l, /guarantee|exact|recreate/i);
});
test("terms come from the design's own settings", () => {
  assert.deepEqual(termsFromPreferences({ style: "Chrome", shape: "Almond", colors: ["Burgundy", "chrome"] }), ["chrome", "almond", "burgundy"]);
  assert.deepEqual(termsFromPreferences(null), []);
  assert.equal(termsFromPreferences({ colors: Array.from({ length: 20 }, (_, i) => `c${i}x`) }).length, 8);
});
test("durations", () => { assert.equal(durationLabel(45), "45 min"); assert.equal(durationLabel(60), "1 h"); assert.equal(durationLabel(90), "1 h 30 min"); });
