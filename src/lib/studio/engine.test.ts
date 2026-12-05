// Run with: npm run test:studio   (node's built-in test runner; no extra dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { StudioError, buildPrompt, cloudflareProvider, parseProviderResponse, runGeneration, sniffImage, validateRequest, type Admin, type ImageProvider } from "./engine.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const U = "11111111-1111-4111-8111-111111111111", P = "22222222-2222-4222-8222-222222222222", R = "33333333-3333-4333-8333-333333333333";
const base = { category: "nails", type: "create", description: "clean luxury nude pink with chrome", idempotency_key: "key-12345678", preferences: { shape: "almond", length: "medium", colors: ["nude pink"], style: "chrome" } };

test("validation: accepts a normal create request and normalises preferences", () => {
  const r = validateRequest({ ...base, preferences: { ...base.preferences, shape: "ALMOND", style: "not-a-style" } });
  assert.equal(r.preferences.shape, "almond"); assert.equal(r.preferences.style, undefined); assert.equal(r.type, "create");
});
test("validation: rejects unknown categories, missing keys, empty creates and refines without a parent", () => {
  assert.throws(() => validateRequest({ ...base, category: "hair" }), (e: StudioError) => e.code === "category_unavailable");
  assert.throws(() => validateRequest({ ...base, idempotency_key: "short" }), (e: StudioError) => e.code === "bad_request");
  assert.throws(() => validateRequest({ category: "nails", type: "create", idempotency_key: "key-12345678", preferences: {} }), (e: StudioError) => e.code === "bad_request");
  assert.throws(() => validateRequest({ ...base, type: "refine", instruction: "darker" }), (e: StudioError) => e.code === "bad_request");
  assert.throws(() => validateRequest({ ...base, reference_id: "not-a-uuid" }), (e: StudioError) => e.code === "bad_request");
  assert.throws(() => validateRequest(null), (e: StudioError) => e.code === "bad_request");
});
test("validation: strips control characters and caps long text", () => {
  const r = validateRequest({ ...base, description: "a\u0000b\n\nc".padEnd(5000, "x") });
  assert.ok(r.description.length <= 800); assert.ok(!/[\u0000-\u001f]/.test(r.description));
});
test("prompt: create includes the customer's choices; refine edits the reference and keeps the rest", () => {
  const create = buildPrompt(validateRequest({ ...base, preferences: { ...base.preferences, avoid: "glitter" } }), false);
  assert.match(create, /almond/); assert.match(create, /nude pink/); assert.match(create, /Avoid: glitter/);
  const refine = buildPrompt(validateRequest({ ...base, type: "refine", parent_id: P, instruction: "make it shorter" }), false);
  assert.match(refine, /first reference image/); assert.match(refine, /make it shorter/); assert.match(refine, /Keep everything else the same/);
});
test("image sniffing recognises png/jpeg/webp and rejects other bytes", () => {
  assert.equal(sniffImage(PNG)?.ext, "png"); assert.equal(sniffImage(JPG)?.ext, "jpg");
  assert.equal(sniffImage(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c])), null);
});

const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
test("provider response: base64 json, raw image, and every failure mapping", async () => {
  assert.deepEqual([...(await parseProviderResponse(json({ success: true, result: { image: Buffer.from(PNG).toString("base64") } })))], [...PNG]);
  assert.deepEqual([...(await parseProviderResponse(new Response(PNG, { headers: { "content-type": "image/png" } })))], [...PNG]);
  const code = async (r: Response) => { try { await parseProviderResponse(r); return "none"; } catch (e) { return (e as StudioError).code; } };
  assert.equal(await code(json({}, 429)), "provider_rate_limited");
  assert.equal(await code(json({}, 401)), "provider_error");
  assert.equal(await code(json({ errors: [{ message: "flagged by safety policy" }] }, 400)), "provider_rejected");
  assert.equal(await code(json({}, 500)), "provider_error");
  assert.equal(await code(json({ success: true, result: {} })), "invalid_output");
  assert.equal(await code(json({ success: false, result: { image: "x" } })), "invalid_output");
});
test("cloudflare adapter: sends a bearer token and multipart fields, never logs/returns the token, maps network and timeout errors", async () => {
  let seen: { url: string; auth: string | null; fields: string[] } | null = null;
  const ok = cloudflareProvider({ accountId: "acct", apiToken: "secret-token", model: "@cf/black-forest-labs/flux-2-klein-4b" }, (async (url: string, init: RequestInit) => {
    const fd = init.body as FormData; seen = { url, auth: (init.headers as Record<string, string>).Authorization, fields: [...fd.keys()] };
    return json({ success: true, result: { image: Buffer.from(PNG).toString("base64") } });
  }) as unknown as typeof fetch);
  const out = await ok.generate({ prompt: "p", images: [{ bytes: PNG, mime: "image/png" }], width: 1024, height: 1024, signal: AbortSignal.timeout(1000) });
  assert.deepEqual([...out.bytes], [...PNG]);
  assert.match(seen!.url, /accounts\/acct\/ai\/run\/@cf\/black-forest-labs\/flux-2-klein-4b$/); assert.equal(seen!.auth, "Bearer secret-token");
  assert.deepEqual(seen!.fields, ["prompt", "width", "height", "input_image_0"]);
  const abort = cloudflareProvider({ accountId: "a", apiToken: "t", model: "m" }, (async () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); }) as unknown as typeof fetch);
  await assert.rejects(abort.generate({ prompt: "p", images: [], width: 1, height: 1, signal: AbortSignal.timeout(1000) }), (e: StudioError) => e.code === "provider_timeout");
  const net = cloudflareProvider({ accountId: "a", apiToken: "t", model: "m" }, (async () => { throw new Error("boom with secret-token"); }) as unknown as typeof fetch);
  await assert.rejects(net.generate({ prompt: "p", images: [], width: 1, height: 1, signal: AbortSignal.timeout(1000) }), (e: StudioError) => e.code === "provider_error" && !e.message.includes("secret-token"));
});

// ───────── orchestration with an in-memory database/storage ─────────
function fakeAdmin(opts: { beginRow?: Record<string, unknown>; files?: Record<string, Uint8Array>; uploadError?: boolean; completeOk?: boolean } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [], files = { ...(opts.files ?? {}) }, removed: string[] = [];
  const admin: Admin = {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === "studio_begin_generation") return { data: [opts.beginRow ?? { generation_id: P, session_id: R, status: "pending", reused: false, error_code: null }], error: null };
      if (fn === "studio_load_inputs") return { data: [{ reference_path: `${U}/ref.png`, parent_path: `${U}/parent.png` }], error: null };
      if (fn === "studio_complete_generation") return { data: opts.completeOk === false ? false : true, error: null };
      return { data: null, error: null };
    },
    storage: { from: (bucket) => ({
      download: async (path) => { const f = files[`${bucket}/${path}`]; return f ? { data: new Blob([f as unknown as BlobPart]), error: null } : { data: null, error: new Error("nf") }; },
      upload: async (path, body) => { if (opts.uploadError) return { error: new Error("up") }; files[`${bucket}/${path}`] = body; return { error: null }; },
      remove: async (paths) => { removed.push(...paths.map((p) => `${bucket}/${p}`)); },
    }) },
  };
  return { admin, calls, files, removed };
}
const okProvider = (seenImages: number[] = []): ImageProvider => ({ name: "t", model: "m", estimatedCostUsd: 0.04, generate: async ({ images }) => { seenImages.push(images.length); return { bytes: PNG }; } });
const failingProvider = (code: string): ImageProvider => ({ name: "t", model: "m", estimatedCostUsd: 0.04, generate: async () => { throw Object.assign(new StudioError(code, 502, "x"), {}); } });

test("run: success stores the file under the user's folder and records usage with the provider cost", async () => {
  const f = fakeAdmin(); const r = await runGeneration({ admin: f.admin, provider: okProvider(), userId: U }, validateRequest(base));
  assert.equal(r.status, "completed"); assert.ok(f.files[`ai-studio/${U}/${P}.png`]);
  const done = f.calls.find((c) => c.fn === "studio_complete_generation")!; assert.equal(done.args.p_cost, 0.04); assert.equal(done.args.p_path, `${U}/${P}.png`);
  assert.ok(!f.calls.some((c) => c.fn === "studio_fail_generation"));
});
test("run: a provider failure marks the generation failed, uploads nothing and never fakes an image", async () => {
  const f = fakeAdmin();
  await assert.rejects(runGeneration({ admin: f.admin, provider: failingProvider("provider_error"), userId: U }, validateRequest(base)), (e: StudioError) => e.code === "provider_error");
  assert.ok(f.calls.some((c) => c.fn === "studio_fail_generation")); assert.ok(!f.calls.some((c) => c.fn === "studio_complete_generation")); assert.equal(Object.keys(f.files).length, 0);
});
test("run: invalid provider output (not an image) fails the generation", async () => {
  const f = fakeAdmin(); const bad: ImageProvider = { name: "t", model: "m", estimatedCostUsd: 0, generate: async () => ({ bytes: new Uint8Array([1, 2, 3, 4]) }) };
  await assert.rejects(runGeneration({ admin: f.admin, provider: bad, userId: U }, validateRequest(base)), (e: StudioError) => e.code === "invalid_output");
  assert.ok(f.calls.some((c) => c.fn === "studio_fail_generation"));
});
test("run: if saving the file fails the generation fails and is not charged", async () => {
  const f = fakeAdmin({ uploadError: true });
  await assert.rejects(runGeneration({ admin: f.admin, provider: okProvider(), userId: U }, validateRequest(base)), (e: StudioError) => e.code === "storage_error");
  assert.ok(f.calls.some((c) => c.fn === "studio_fail_generation")); assert.ok(!f.calls.some((c) => c.fn === "studio_complete_generation"));
});
test("run: if recording completion fails, the stored file is removed and the generation fails", async () => {
  const f = fakeAdmin({ completeOk: false });
  await assert.rejects(runGeneration({ admin: f.admin, provider: okProvider(), userId: U }, validateRequest(base)), (e: StudioError) => e.code === "storage_error");
  assert.deepEqual(f.removed, [`ai-studio/${U}/${P}.png`]);
});
test("run: quota and consent refusals from the database never reach the provider", async () => {
  for (const code of ["limit_monthly", "limit_daily", "consent_required", "busy", "studio_disabled"]) {
    let called = false; const spy: ImageProvider = { name: "t", model: "m", estimatedCostUsd: 0, generate: async () => { called = true; return { bytes: PNG }; } };
    const f = fakeAdmin({ beginRow: { generation_id: null, session_id: null, status: null, reused: false, error_code: code } });
    await assert.rejects(runGeneration({ admin: f.admin, provider: spy, userId: U }, validateRequest(base)), (e: StudioError) => e.code === code);
    assert.equal(called, false);
  }
});
test("run: a repeated idempotency key returns the existing generation without calling the provider", async () => {
  let called = false; const spy: ImageProvider = { name: "t", model: "m", estimatedCostUsd: 0, generate: async () => { called = true; return { bytes: PNG }; } };
  const f = fakeAdmin({ beginRow: { generation_id: P, session_id: R, status: "completed", reused: true, error_code: null } });
  const r = await runGeneration({ admin: f.admin, provider: spy, userId: U }, validateRequest(base));
  assert.equal(r.reused, true); assert.equal(called, false);
});
test("run: refine sends the parent design first, then the optional reference photo", async () => {
  const seen: number[] = []; const f = fakeAdmin({ files: { [`ai-studio/${U}/parent.png`]: PNG, [`customer-references/${U}/ref.png`]: PNG } });
  await runGeneration({ admin: f.admin, provider: okProvider(seen), userId: U }, validateRequest({ ...base, type: "refine", parent_id: P, instruction: "more minimal", reference_id: R }));
  assert.deepEqual(seen, [2]);
  const begin = f.calls.find((c) => c.fn === "studio_begin_generation")!; assert.equal(begin.args.p_parent, P); assert.equal(begin.args.p_type, "refine");
});
test("run: a missing parent file fails the refinement instead of generating something unrelated", async () => {
  const f = fakeAdmin();   // parent file not present in storage
  await assert.rejects(runGeneration({ admin: f.admin, provider: okProvider(), userId: U }, validateRequest({ ...base, type: "refine", parent_id: P, instruction: "darker" })), (e: StudioError) => e.code === "storage_error");
});
test("run: the user id passed to the database is the verified one, and provider secrets never appear in database calls", async () => {
  const f = fakeAdmin(); await runGeneration({ admin: f.admin, provider: okProvider(), userId: U }, validateRequest(base));
  assert.equal(f.calls.find((c) => c.fn === "studio_begin_generation")!.args.p_user, U); assert.ok(!JSON.stringify(f.calls).includes("secret"));
});
