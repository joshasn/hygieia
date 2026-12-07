import { defaultAvailability } from "./registry";
import type { OnboardingDraft, SubmissionReceipt } from "./types";

/**
 * DATA-ACCESS SEAM
 * ---------------------------------------------------------------------------------------------------------
 * The UI only talks to `OnboardingRepository`. Today the only implementation is `localDraftRepository`,
 * a browser-only PROTOTYPE: drafts live in localStorage on this device and "submitting" writes a local
 * receipt. NOTHING is sent to Supabase or reviewed by anyone.
 *
 * Production wiring (see docs/UNIFAI_ONBOARDING.md): add `supabaseRepository` implementing the same
 * interface — saveDraft → upsert into the applicant's draft application, image uploads → Storage,
 * submitForApproval → the existing `submit_application` workflow — then swap `repository` below.
 */
export interface OnboardingRepository {
  readonly mode: "local-prototype" | "supabase";
  load(): OnboardingDraft | null;
  save(draft: OnboardingDraft): void;       // throws if the browser refuses (quota / private mode)
  clear(): void;
  submitForApproval(draft: OnboardingDraft): Promise<SubmissionReceipt>;
  loadReceipt(): SubmissionReceipt | null;
}

export const emptyDraft = (): OnboardingDraft => ({
  version: 1, step: 1, category: null, businessType: "",
  info: { name: "", address: "", phone: "", email: "", description: "", logo: null, cover: null },
  items: [], availability: defaultAvailability(null), updatedAt: null,
});

const DRAFT_KEY = "unifai.onboarding.draft.v1";
const RECEIPT_KEY = "unifai.onboarding.receipt.v1";

export const localDraftRepository: OnboardingRepository = {
  mode: "local-prototype",
  load() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw) as OnboardingDraft;
      return d?.version === 1 ? d : null;
    } catch { return null; }
  },
  save(draft) { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, updatedAt: new Date().toISOString() })); },
  clear() { localStorage.removeItem(DRAFT_KEY); localStorage.removeItem(RECEIPT_KEY); },
  loadReceipt() {
    try { const r = localStorage.getItem(RECEIPT_KEY); return r ? (JSON.parse(r) as SubmissionReceipt) : null; } catch { return null; }
  },
  async submitForApproval() {
    // Prototype only: records a local receipt. No network call, no review queue.
    const receipt: SubmissionReceipt = {
      reference: `UNI-${Date.now().toString(36).toUpperCase()}`, submittedAt: new Date().toISOString(), status: "pending_approval", mode: "local-prototype",
    };
    localStorage.setItem(RECEIPT_KEY, JSON.stringify(receipt));
    return receipt;
  },
};

export const repository: OnboardingRepository = localDraftRepository;

/** Downscale an uploaded image in the browser so drafts fit in storage. Rejects non-images and files over 8 MB. */
export function readImage(file: File, maxEdge: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return reject(new Error("Use a PNG, JPG or WebP image."));
    if (file.size > 8 * 1024 * 1024) return reject(new Error("That image is over 8 MB. Choose a smaller one."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("We couldn't read that image.")); };
    img.src = url;
  });
}
