import test from "node:test";
import assert from "node:assert/strict";
import { EXPLORE_CATEGORIES, HOME_CATEGORIES, businessCategoryFor, exploreOrder, exploreStyles, matchCategory, personalizeOrder, stylesFor, topCategories } from "../config/home.ts";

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

test("explore: styles follow the selected category and never leak across", () => {
  assert.ok(exploreStyles("barbers").some((s) => s.label === "Fade"));
  assert.ok(!exploreStyles("barbers").some((s) => s.label === "Chrome"));
  assert.deepEqual(exploreStyles(null), []);
  assert.deepEqual(exploreStyles("unknown"), []);
  for (const c of EXPLORE_CATEGORIES) assert.ok(c.styles.length >= 4, c.slug);
});
test("explore: chips are ordered, renamed, and only for categories that exist", () => {
  const tops = [{ slug: "brows", name: "Brows" }, { slug: "tattoos", name: "Tattoos" }, { slug: "nails", name: "Nails" }, { slug: "beauty-and-skin", name: "Beauty and Skin" }];
  assert.deepEqual(exploreOrder(tops), [{ slug: "nails", label: "Nails" }, { slug: "tattoos", label: "Tattoos" }, { slug: "beauty-and-skin", label: "Esthetics" }, { slug: "brows", label: "Brows" }]);
  assert.equal(exploreOrder([]).length, 0);
});
test("barbers map to the barbers business category", () => { assert.equal(businessCategoryFor("barbers"), "barbers"); });
