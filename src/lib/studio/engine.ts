/**
 * HYGIEIA AI Studio generation engine (server side). Self-contained on purpose: no framework imports, so it can be unit-tested with `node --test`.
 * Responsibilities: validate the request, build the prompt, reserve quota in the database, call the image provider, store the file, record the outcome.
 * It NEVER returns a placeholder image: if the provider fails, the generation is marked failed and the error is surfaced.
 */

// ───────── errors ─────────
export class StudioError extends Error {
  code: string; status: number;
  constructor(code: string, status: number, message: string) { super(message); this.code = code; this.status = status; }
}
const MESSAGES: Record<string, [number, string]> = {
  studio_not_configured: [503, "AI Studio isn't available yet."],
  studio_disabled: [503, "AI Studio is temporarily unavailable."],
  category_unavailable: [400, "That category isn't available yet."],
  consent_required: [403, "Please accept the AI Studio terms first."],
  reference_not_found: [400, "That reference photo wasn't found."],
  parent_not_found: [400, "That design can't be refined."],
  session_not_found: [400, "That session wasn't found."],
  busy: [429, "A design is already being created. Please wait for it to finish."],
  limit_daily: [429, "You've reached today's AI Studio limit. Try again tomorrow."],
  limit_monthly: [429, "You've used all your AI Studio designs for this month."],
  bad_request: [400, "That request wasn't valid."],
  provider_rate_limited: [503, "The AI service is busy right now. Nothing was charged to your allowance; please try again shortly."],
  provider_rejected: [422, "The AI service couldn't create that design. Try describing it differently."],
  provider_timeout: [504, "The design took too long to create. Nothing was charged to your allowance; please try again."],
  provider_error: [502, "The AI service had a problem. Nothing was charged to your allowance; please try again."],
  invalid_output: [502, "The AI service returned something unusable. Nothing was charged to your allowance; please try again."],
  storage_error: [500, "We couldn't save the design. Nothing was charged to your allowance; please try again."],
};
export function studioError(code: string): StudioError { const [status, message] = MESSAGES[code] ?? [500, "Something went wrong."]; return new StudioError(code, status, message); }

// ───────── request validation ─────────
export const NAIL_OPTIONS = {
  shapes: ["almond", "square", "squoval", "oval", "coffin", "stiletto", "round"],
  lengths: ["short", "medium", "long"],
  styles: ["minimalist", "french tips", "chrome", "cat-eye", "glitter", "floral", "luxury", "abstract", "seasonal", "3D art"],
  occasions: ["everyday", "wedding", "vacation", "party", "formal event", "work", "holiday", "other"],
  maintenance: ["low", "medium", "high"],
} as const;

export type Preferences = { shape?: string; length?: string; colors?: string[]; style?: string; occasion?: string; aesthetic?: string; maintenance?: string; budget?: string; avoid?: string };
export type GenerateRequest = {
  category: "nails"; type: "create" | "refine"; sessionId: string | null; parentId: string | null; description: string; instruction: string;
  preferences: Preferences; referenceId: string | null; key: string;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const oneOf = (v: unknown, list: readonly string[]) => { const s = clean(v, 40).toLowerCase(); return list.includes(s) ? s : undefined; };

export function validateRequest(raw: unknown): GenerateRequest {
  const bad = () => studioError("bad_request");
  if (!raw || typeof raw !== "object") throw bad();
  const r = raw as Record<string, unknown>;
  if (r.category !== "nails") throw studioError("category_unavailable");
  const type = r.type === "refine" ? "refine" : r.type === "create" ? "create" : null;
  if (!type) throw bad();
  const key = clean(r.idempotency_key, 80);
  if (key.length < 8) throw bad();
  const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const p = (r.preferences && typeof r.preferences === "object" ? r.preferences : {}) as Record<string, unknown>;
  const colors = Array.isArray(p.colors) ? p.colors.map((c) => clean(c, 30)).filter(Boolean).slice(0, 5) : [];
  const preferences: Preferences = {
    shape: oneOf(p.shape, NAIL_OPTIONS.shapes), length: oneOf(p.length, NAIL_OPTIONS.lengths), style: oneOf(p.style, NAIL_OPTIONS.styles),
    occasion: oneOf(p.occasion, NAIL_OPTIONS.occasions), maintenance: oneOf(p.maintenance, NAIL_OPTIONS.maintenance),
    colors: colors.length ? colors : undefined, aesthetic: clean(p.aesthetic, 120) || undefined, budget: clean(p.budget, 60) || undefined, avoid: clean(p.avoid, 200) || undefined,
  };
  const description = clean(r.description, 800), instruction = clean(r.instruction, 300);
  const parentId = id(r.parent_id);
  if (type === "refine" && (!parentId || !instruction)) throw bad();
  if (type === "create" && !description && !preferences.style && !colors.length && !preferences.aesthetic) throw bad();
  if (r.reference_id != null && !id(r.reference_id)) throw bad();
  if (r.session_id != null && !id(r.session_id)) throw bad();
  return { category: "nails", type, sessionId: id(r.session_id), parentId, description, instruction, preferences, referenceId: id(r.reference_id), key };
}

// ───────── prompt building ─────────
const list = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join("; ");
export function buildPrompt(req: GenerateRequest, hasReference: boolean): string {
  const p = req.preferences;
  if (req.type === "refine") {
    return [
      "Edit the nail design shown in the first reference image.",
      `Requested change: ${req.instruction}.`,
      "Keep everything else the same: the same hand, pose, skin tone, framing, background and lighting. Change only the nail design as requested.",
      p.avoid ? `Avoid: ${p.avoid}.` : "",
      "Photorealistic, high quality, natural-looking nails. No text, no watermark.",
    ].filter(Boolean).join(" ");
  }
  const SHAPES: Record<string, string> = {
    almond: "almond-shaped nails: narrow at the sides, gently tapering to a soft rounded point, like an almond",
    square: "square nails: straight flat tip with sharp square corners",
    squoval: "squoval nails: square tip with softly rounded corners",
    oval: "oval nails: rounded oval tip with no corners",
    coffin: "coffin (ballerina) nails: tapered sides with a flat squared-off tip",
    stiletto: "stiletto nails: long, tapering to a sharp pointed tip",
    round: "round nails: short rounded tip following the fingertip curve",
  };
  const LENGTHS: Record<string, string> = {
    short: "SHORT: cut very short, ending exactly at the tip of the fingertip with no extension beyond the finger, a small nail plate with the fingertip visible below the nail",
    medium: "MEDIUM length: extending a little beyond the fingertip, about one third of the finger's last segment past the finger",
    long: "LONG: clearly extending well past the fingertip, a long free edge, noticeably longer than the nail bed",
  };
  const NOT_LENGTH: Record<string, string> = {
    short: "Not long nails, no extensions, no acrylic length.",
    medium: "Not very short nails and not very long nails.",
    long: "Not short nails, not bitten or trimmed nails.",
  };
  const c = p.colors?.length ? p.colors.join(" and ") : "";
  // Colour leads as the subject of the photo (small image models follow the first clause best); never negate a colour, naming it attracts it.
  const opening = c
    ? `A close-up photo of a hand with glossy, fully opaque ${c} nail polish on every nail, the ${c} colour clearly visible and true to its name.`
    : "A close-up photo of a hand showing a manicure.";
  const form = list([p.shape && (SHAPES[p.shape] ?? `${p.shape} nails`), p.length && (LENGTHS[p.length] ?? `${p.length} length`)]);
  const extras = list([
    p.style && `${p.style} nail art style (applied on top of the stated colours)`, p.occasion && `suited to a ${p.occasion} occasion`,
    p.aesthetic && `${p.aesthetic} aesthetic`, p.maintenance && `${p.maintenance}-maintenance look`,
  ]);
  return [
    opening,
    form ? `The nails are ${form}.` : "",
    p.length ? NOT_LENGTH[p.length] ?? "" : "",
    extras ? `Design: ${extras}.` : "",
    req.description ? `Design brief from the customer: ${req.description}.` : "",
    "All five nails are visible, evenly shaped and identical in shape and length, clearly detailed, on natural well-formed fingers.",
    p.avoid ? `Avoid: ${p.avoid}.` : "",
    hasReference ? "Use the reference image only as inspiration for mood and style; create an original design, do not copy it." : "",
    "Photorealistic, soft natural lighting, clean neutral background. No text, no logos, no watermark.",
  ].filter(Boolean).join(" ");
}
export function buildTitle(req: GenerateRequest): string {
  const p = req.preferences; const bits = [p.length, p.shape, p.style, p.colors?.[0]].filter(Boolean);
  const t = bits.length ? bits.join(" ") : req.description.split(" ").slice(0, 6).join(" ") || "Nail design";
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 80);
}

// ───────── images ─────────
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export function sniffImage(b: Uint8Array): { mime: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length > 11 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { mime: "image/webp", ext: "webp" };
  return null;
}
const fromBase64 = (s: string) => Uint8Array.from(Buffer.from(s.replace(/^data:image\/\w+;base64,/, ""), "base64"));

// ───────── provider abstraction ─────────
export type ImageInput = { bytes: Uint8Array; mime: string };
export type ImageProvider = {
  name: string; model: string; estimatedCostUsd: number;
  generate(i: { prompt: string; images: ImageInput[]; width: number; height: number; signal: AbortSignal }): Promise<{ bytes: Uint8Array }>;
};

/** Cloudflare Workers AI REST adapter (multipart form input; FLUX.2 klein supports up to 4 reference images as input_image_0..3). */
export function cloudflareProvider(cfg: { accountId: string; apiToken: string; model: string; estimatedCostUsd?: number }, fetchImpl: typeof fetch = fetch): ImageProvider {
  return {
    name: "cloudflare", model: cfg.model, estimatedCostUsd: cfg.estimatedCostUsd ?? 0,
    async generate({ prompt, images, width, height, signal }) {
      const form = new FormData();
      form.append("prompt", prompt); form.append("width", String(width)); form.append("height", String(height));
      images.slice(0, 4).forEach((im, i) => form.append(`input_image_${i}`, new Blob([im.bytes as unknown as BlobPart], { type: im.mime }), `ref${i}`));
      let res: Response;
      try {
        res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/ai/run/${cfg.model}`, { method: "POST", headers: { Authorization: `Bearer ${cfg.apiToken}` }, body: form, signal });
      } catch (e) {
        if ((e as Error)?.name === "AbortError" || (e as Error)?.name === "TimeoutError") throw studioError("provider_timeout");
        throw studioError("provider_error");
      }
      return { bytes: await parseProviderResponse(res) };
    },
  };
}
export async function parseProviderResponse(res: Response): Promise<Uint8Array> {
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 429) throw studioError("provider_rate_limited");
    if (res.status === 401 || res.status === 403) throw studioError("provider_error");           // credentials problem: never shown to customers
    if ((res.status === 400 || res.status === 422) && /flag|moderat|safety|policy|inappropriate|nsfw|blocked/i.test(text)) throw studioError("provider_rejected");
    if (res.status === 400 || res.status === 422) throw studioError("provider_rejected");
    throw studioError("provider_error");
  }
  if (type.startsWith("image/")) return new Uint8Array(await res.arrayBuffer());
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: unknown } | null;
  const result = body?.result as { image?: string } | string | undefined;
  const b64 = typeof result === "string" ? result : result?.image;
  if (body?.success === false || typeof b64 !== "string" || !b64) throw studioError("invalid_output");
  return fromBase64(b64);
}

// ───────── orchestration ─────────
type DbResult = { data: unknown; error: { message: string } | null };
export type Admin = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<DbResult>;
  storage: { from(bucket: string): {
    download(path: string): PromiseLike<{ data: Blob | null; error: unknown }>;
    upload(path: string, body: Uint8Array, opts: { contentType: string; upsert: boolean }): PromiseLike<{ error: unknown }>;
    remove(paths: string[]): PromiseLike<unknown>;
  } };
};
export type GenerateResult = { generationId: string; sessionId: string; status: "pending" | "processing" | "completed" | "failed" | "failed_now"; reused: boolean };

export async function runGeneration(deps: { admin: Admin; provider: ImageProvider; userId: string; timeoutMs?: number; now?: () => number }, req: GenerateRequest): Promise<GenerateResult> {
  const { admin, provider, userId } = deps; const now = deps.now ?? Date.now;
  const prompt = buildPrompt(req, !!req.referenceId);
  const begin = await admin.rpc("studio_begin_generation", {
    p_user: userId, p_session: req.sessionId, p_category: req.category, p_type: req.type, p_parent: req.parentId, p_title: buildTitle(req),
    p_description: req.type === "refine" ? req.instruction : req.description, p_prefs: req.preferences, p_prompt: prompt, p_reference: req.referenceId,
    p_key: req.key, p_provider: provider.name, p_model: provider.model,
  });
  if (begin.error) throw studioError("provider_error");
  const row = (begin.data as { generation_id: string | null; session_id: string | null; status: string | null; reused: boolean; error_code: string | null }[] | null)?.[0];
  if (!row) throw studioError("provider_error");
  if (row.error_code) throw studioError(row.error_code);
  const id = row.generation_id!, sessionId = row.session_id!;
  if (row.reused) return { generationId: id, sessionId, status: row.status as GenerateResult["status"], reused: true };   // the same request was already handled: never charge or generate twice

  const started = now(); let uploaded: string | null = null;
  const fail = async (e: unknown): Promise<never> => {
    const err = e instanceof StudioError ? e : studioError("provider_error");
    if (uploaded) await admin.storage.from("ai-studio").remove([uploaded]);
    await admin.rpc("studio_fail_generation", { p_id: id, p_code: err.code, p_message: err.message });
    throw err;
  };
  try {
    await admin.rpc("studio_mark_processing", { p_id: id });
    const inputs = await admin.rpc("studio_load_inputs", { p_id: id });
    const paths = (inputs.data as { reference_path: string | null; parent_path: string | null }[] | null)?.[0];
    const images: ImageInput[] = [];
    const load = async (bucket: string, path: string | null | undefined) => {
      if (!path) return;
      const d = await admin.storage.from(bucket).download(path);
      if (d.error || !d.data) throw studioError("storage_error");
      const bytes = new Uint8Array(await d.data.arrayBuffer());
      const kind = sniffImage(bytes);
      if (!kind || bytes.length > MAX_IMAGE_BYTES) throw studioError("invalid_output");
      images.push({ bytes, mime: kind.mime });
    };
    if (req.type === "refine") await load("ai-studio", paths?.parent_path);          // the design being refined is ALWAYS the first reference image
    if (req.referenceId) await load("customer-references", paths?.reference_path);

    const out = await provider.generate({ prompt, images, width: 1024, height: 1024, signal: AbortSignal.timeout(deps.timeoutMs ?? 55_000) });
    const kind = sniffImage(out.bytes);
    if (!kind || out.bytes.length > MAX_IMAGE_BYTES) throw studioError("invalid_output");

    const path = `${userId}/${id}.${kind.ext}`;
    const up = await admin.storage.from("ai-studio").upload(path, out.bytes, { contentType: kind.mime, upsert: false });
    if (up.error) throw studioError("storage_error");
    uploaded = path;
    const done = await admin.rpc("studio_complete_generation", { p_id: id, p_path: path, p_duration_ms: now() - started, p_units: 1, p_cost: provider.estimatedCostUsd });
    if (done.error || done.data !== true) throw studioError("storage_error");
    return { generationId: id, sessionId, status: "completed", reused: false };
  } catch (e) { return fail(e); }
}
