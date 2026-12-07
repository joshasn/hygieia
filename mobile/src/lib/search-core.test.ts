import { test } from "node:test";
import assert from "node:assert/strict";
import { addRecent, buildSuggestions, parseQuery, POPULAR_SEARCHES } from "./search-core.ts";

test("recent searches are newest first, unique, capped, and ignore tiny input", () => {
  let l: string[] = [];
  for (const q of ["Gel nails", "Balayage", "gel  nails", "x"]) l = addRecent(l, q);
  assert.deepEqual(l, ["gel nails", "Balayage"]);
  assert.equal(addRecent(Array.from({ length: 8 }, (_, i) => "q" + i), "new").length, 8);
});
test("generic words turn a query into a category search only when nothing else is left", () => {
  assert.deepEqual(parseQuery("Nail salons"), { text: "", category: "nails" });
  assert.deepEqual(parseQuery("Hair stylists"), { text: "", category: "hair" });
  assert.deepEqual(parseQuery("Gel nails"), { text: "gel nails", category: null });
  assert.deepEqual(parseQuery("Fine line tattoo"), { text: "fine line tattoo", category: null });
  assert.deepEqual(parseQuery("salon"), { text: "salon", category: null });
});
test("suggestions rank prefix matches first, dedupe, and need two characters", () => {
  const pool = [{ kind: "service" as const, label: "Gel Manicure", query: "Gel Manicure" }, { kind: "service" as const, label: "Soft Gel Extensions", query: "x" },
    { kind: "service" as const, label: "gel manicure", query: "dup" }, { kind: "business" as const, label: "Gelato Nails", query: "Gelato Nails" }, { kind: "business" as const, label: "Other", query: "o" }];
  const r = buildSuggestions("gel", pool);
  assert.deepEqual(r.map((s) => s.label), ["Gel Manicure", "Gelato Nails", "Soft Gel Extensions"]);
  assert.deepEqual(buildSuggestions("g", pool), []);
});
test("popular searches are the briefed examples", () => { assert.ok(POPULAR_SEARCHES.includes("Fade haircut") && POPULAR_SEARCHES.length === 8); });
