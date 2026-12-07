"use client";
import { useCallback, useSyncExternalStore } from "react";
import { emptyDraft, repository } from "./repository";
import type { OnboardingDraft, SubmissionReceipt } from "./types";

/** Tiny external store over the repository so the draft survives reloads without effect-driven hydration. */
let cache: OnboardingDraft | null | undefined; // undefined = not read yet
const listeners = new Set<() => void>();
let saveError: string | null = null;

function read(): OnboardingDraft | null {
  if (cache === undefined) cache = repository.load() ?? emptyDraft();
  return cache;
}
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const errSub = subscribe;

export function useDraft() {
  const draft = useSyncExternalStore(subscribe, read, () => null); // null on the server → render a loading shell
  const error = useSyncExternalStore(errSub, () => saveError, () => null);
  const update = useCallback((patch: (d: OnboardingDraft) => OnboardingDraft) => {
    const next = patch(read() ?? emptyDraft());
    cache = next;
    try { repository.save(next); saveError = null; } catch { saveError = "We couldn't save your draft on this device (storage may be full or blocked). Remove an image and try again."; }
    emit();
  }, []);
  const reset = useCallback(() => { repository.clear(); cache = emptyDraft(); saveError = null; emit(); }, []);
  return { draft, update, reset, saveError: error };
}

/** Submission receipt store (separate so the confirmation screen survives a reload). */
let receiptCache: SubmissionReceipt | null | undefined;
const rListeners = new Set<() => void>();
const readReceipt = () => (receiptCache === undefined ? (receiptCache = repository.loadReceipt()) : receiptCache);
export function useReceipt() {
  const receipt = useSyncExternalStore((l) => { rListeners.add(l); return () => { rListeners.delete(l); }; }, readReceipt, () => null);
  const set = useCallback((r: SubmissionReceipt | null) => { receiptCache = r; rListeners.forEach((l) => l()); }, []);
  return { receipt, setReceipt: set };
}
