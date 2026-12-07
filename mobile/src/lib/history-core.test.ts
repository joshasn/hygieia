import { test } from "node:test";
import assert from "node:assert/strict";
import { canBookAgain, canReview, pricePaid, bookAgainDraft, mergeLook } from "./history-core.ts";

test("only completed appointments can be booked again or reviewed", () => {
  assert.equal(canBookAgain("completed"), true); assert.equal(canBookAgain("confirmed"), false); assert.equal(canBookAgain("cancelled_by_customer"), false);
  assert.equal(canReview("completed", false), true); assert.equal(canReview("completed", true), false); assert.equal(canReview("no_show", false), false);
});
test("price paid prefers recorded payments", () => {
  assert.equal(pricePaid({ paid_minor: 30000, price_minor: 50000 }), 30000);
  assert.equal(pricePaid({ paid_minor: 0, price_minor: 50000 }), 50000);
  assert.equal(pricePaid({ paid_minor: 0, price_minor: null }), 0);
});
test("book again keeps preferences, never images", () => {
  const d = bookAgainDraft({ styles: ["French"], options: { shape: "Almond" }, expectation: "close", notes: "short" });
  assert.deepEqual(d.styles, ["French"]); assert.equal(d.notes, "short");
  assert.equal("refIds" in d, false);
  assert.deepEqual(bookAgainDraft(null), { styles: [], options: {}, expectation: null, notes: "" });
});
test("saving a look adds to My Style without removing anything", () => {
  const s = { categories: ["hair"], colors: ["red"], styles: ["Bob"], attributes: { nails: { shape: "Square" } }, use_for_personalization: false };
  const m = mergeLook(s, "nails", { styles: ["French", "Bob"], options: { shape: "Almond", length: "Short" }, expectation: null, notes: null });
  assert.deepEqual(m.categories, ["hair", "nails"]); assert.deepEqual(m.styles, ["Bob", "French"]);
  assert.deepEqual(m.attributes.nails, { shape: "Square", length: "Short" });   // existing choice wins
  assert.equal(m.use_for_personalization, false); assert.deepEqual(m.colors, ["red"]);
  assert.equal(mergeLook(null, "nails", null).categories[0], "nails");
  assert.equal(mergeLook({ ...s, styles: Array.from({ length: 20 }, (_, i) => "s" + i) }, "nails", { styles: ["x"], options: {}, expectation: null, notes: null }).styles.length, 20);
});
