import test from "node:test";
import assert from "node:assert/strict";
import { HOME_CATEGORIES, businessCategoryFor, matchCategory, personalizeOrder, stylesFor, topCategories } from "../config/home.ts";

test("styles adapt to the selected category", () => {
  assert.deepEqual(stylesFor("tattoos").map((s) => s.label), ["Fine Line", "Minimal", "Traditional", "Blackwork", "Realism"]);
  assert.ok(stylesFor("nails").some((s) => s.label === "Chrome"));
  assert.ok(!stylesFor("lashes").some((s) => s.label === "Chrome"));
});
test("no category falls back to shared styles, without duplicates", () => {
  const all = stylesFor(null); assert.ok(all.length > 0 && all.length <= 8);
  assert.equal(new Set(all.map((s) => s.term)).size, all.length);
});
test("every category has styles", () => { for (const c of HOME_CATEGORIES) assert.ok(c.styles.length >= 5, c.slug); });
test("post categories map to business categories", () => {
  assert.equal(businessCategoryFor("nails-chrome-nails"), "nails");
  assert.equal(businessCategoryFor("tattoos-fine-line"), "tattoos");
  assert.equal(businessCategoryFor("brows-brow-shaping"), "esthetics");
  assert.equal(businessCategoryFor("unknown"), null);
  assert.equal(businessCategoryFor(null), null);
});
test("personalization is stable and only reorders", () => {
  const items = [{ n: 1, categorySlugs: ["hair"] }, { n: 2, categorySlugs: ["nails"] }, { n: 3, categorySlugs: ["hair"] }, { n: 4, categorySlugs: ["nails"] }];
  assert.deepEqual(personalizeOrder(items, ["nails"]).map((i) => i.n), [2, 4, 1, 3]);
  assert.deepEqual(personalizeOrder(items, []).map((i) => i.n), [1, 2, 3, 4]);
});
test("top categories and search matching", () => {
  assert.deepEqual(topCategories(["a", "b", "a", "c", "a", "b"], 2), ["a", "b"]);
  assert.equal(matchCategory("tattoo")?.slug, "tattoos");
  assert.equal(matchCategory("nai")?.slug, "nails");
  assert.equal(matchCategory("zz"), undefined);
});
