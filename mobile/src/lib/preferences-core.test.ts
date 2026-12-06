import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, cleanOptions, defFor, draftHasContent, emptyDraft, fieldsFor, imageCount } from "./preferences-core.ts";

test("every supported category has style cards and fields; unknown falls back to other", () => {
  for (const k of ["nails", "hair", "lashes", "tattoos", "barbers", "esthetics", "massage", "pet-grooming", "auto-detailing"]) {
    assert.ok(CATALOG[k].styles.length > 0 && CATALOG[k].fields.length > 0, k);
  }
  assert.equal(defFor("nope").slug, "other");
  assert.equal(defFor(null).fields.length, 0);
});
test("an empty draft has no content, so skipping is the default", () => {
  assert.equal(draftHasContent(emptyDraft()), false);
  assert.equal(draftHasContent({ ...emptyDraft(), notes: "  " }), false);
  assert.equal(draftHasContent({ ...emptyDraft(), notes: "hi" }), true);
  assert.equal(draftHasContent({ ...emptyDraft(), designIds: ["g"] }), true);
});
test("images are counted across all sources", () => {
  assert.equal(imageCount({ ...emptyDraft(), refIds: ["a"], postIds: ["b"], designIds: ["c", "d"] }), 4);
});
test("empty option values are dropped", () => {
  assert.deepEqual(cleanOptions({ shape: "almond", length: "", finish: [], color: ["nude"] }), { shape: "almond", color: ["nude"] });
});
test("a business can hide a field and narrow choices, and cannot add new ones", () => {
  const nails = defFor("nails");
  const f = fieldsFor(nails, [{ field_key: "complexity", enabled: false, choices: [] }, { field_key: "shape", enabled: true, choices: ["Almond", "Square"] }]);
  assert.equal(f.find((x) => x.key === "complexity"), undefined);
  assert.deepEqual(f.find((x) => x.key === "shape")!.choices, ["Almond", "Square"]);
  assert.equal(f.find((x) => x.key === "length")!.choices.length, nails.fields.find((x) => x.key === "length")!.choices.length);
});
