"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Clock, Save } from "lucide-react";
import { getCategory, STEPS } from "@/lib/onboarding/registry";
import { repository } from "@/lib/onboarding/repository";
import { firstInvalidStep, validateStep } from "@/lib/onboarding/validation";
import { useDraft, useReceipt } from "@/lib/onboarding/useDraft";
import type { Errors } from "@/lib/onboarding/types";
import { ListingPreview, PreviewNotice } from "./Preview";
import { StepAvailability, StepBusiness, StepCategory, StepOffer } from "./Steps";
import { Stepper } from "./Stepper";
import { Alert, Btn, Card } from "./ui";

const TITLES: Record<number, [string, string]> = {
  1: ["Create your business listing", "First, tell us what type of business you operate."],
  2: ["Tell us about your business", "This is what customers see first. You can refine it any time."],
  3: ["What do you offer?", "Add what customers can book or buy. You can edit these later."],
  4: ["Set your availability", "Tell us when you operate and how customers can reach you."],
};

type View = "steps" | "preview" | "saved";

export function OnboardingFlow() {
  const { draft, update, reset, saveError } = useDraft();
  const { receipt, setReceipt } = useReceipt();
  const [errors, setErrors] = useState<Errors>({});
  const [view, setView] = useState<View>("steps");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const focusTop = () => requestAnimationFrame(() => { top.current?.scrollIntoView({ block: "start" }); top.current?.focus({ preventScroll: true }); });

  if (!draft) return <Shell><div className="h-64 animate-pulse rounded-2xl bg-edge/40" role="status" aria-label="Loading your draft" /></Shell>;

  if (receipt) return (
    <Shell>
      <div ref={top} tabIndex={-1} className="mx-auto max-w-xl text-center outline-none">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-olive-soft text-olive-dark"><CheckCircle2 size={28} aria-hidden /></span>
        <h1 className="mt-5 font-serif text-3xl text-charcoal">Submitted for approval</h1>
        <p className="mt-3 text-charcoal/80">Thanks. <strong>{draft.info.name || "Your business"}</strong> is now waiting for review by the UNIFAI team. <strong>Your listing is not live yet</strong> — it will only appear to customers once it has been approved.</p>
        <Card className="mt-6 text-left text-sm">
          <dl className="space-y-2">
            <div className="flex justify-between"><dt className="text-muted">Reference</dt><dd className="font-mono text-charcoal">{receipt.reference}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Status</dt><dd className="inline-flex items-center gap-1.5 text-charcoal"><Clock size={14} aria-hidden />Pending approval</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Submitted</dt><dd className="text-charcoal">{new Date(receipt.submittedAt).toLocaleString()}</dd></div>
          </dl>
        </Card>
        {receipt.mode === "local-prototype" && <div className="mt-4 text-left"><Alert tone="info"><strong>Prototype mode.</strong> This was saved on this device only. It has not been sent to UNIFAI&apos;s review team yet.</Alert></div>}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Btn variant="secondary" onClick={() => { reset(); setReceipt(null); setView("steps"); }}>Start another listing</Btn>
          <Link href="/business" className="inline-flex h-11 items-center rounded-xl px-5 text-sm text-muted hover:text-charcoal">Back to business home</Link>
        </div>
      </div>
    </Shell>
  );

  const cat = getCategory(draft.category);
  const step = draft.step;
  const goStep = (n: 1 | 2 | 3 | 4) => { update((d) => ({ ...d, step: n })); setErrors({}); setView("steps"); focusTop(); };

  function next() {
    const e = validateStep(draft!, step); setErrors(e);
    if (Object.keys(e).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid=true], [role=alert]")?.scrollIntoView({ block: "center", behavior: "smooth" })); return; }
    if (step === 4) { setView("preview"); focusTop(); } else goStep((step + 1) as 2 | 3 | 4);
  }

  async function submit() {
    const bad = firstInvalidStep(draft!);
    if (bad) { setSubmitError("Some details are incomplete. Please finish them before submitting."); goStep(bad as 1 | 2 | 3 | 4); return; }
    setSubmitting(true); setSubmitError(null);
    try { setReceipt(await repository.submitForApproval(draft!)); focusTop(); }
    catch { setSubmitError("We couldn't submit your listing. Your draft is safe — please try again."); }
    finally { setSubmitting(false); }
  }

  if (view === "saved") return (
    <Shell>
      <div ref={top} tabIndex={-1} className="mx-auto max-w-md text-center outline-none">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-olive-soft text-olive-dark"><Save size={22} aria-hidden /></span>
        <h1 className="mt-4 font-serif text-2xl text-charcoal">Draft saved</h1>
        <p className="mt-2 text-sm text-charcoal/80">Your progress is stored on this device. Come back to this page any time to pick up where you left off.</p>
        <div className="mt-6 flex justify-center gap-3"><Btn onClick={() => setView("steps")}>Continue now</Btn><Link href="/business" className="inline-flex h-11 items-center rounded-xl px-5 text-sm text-muted hover:text-charcoal">Leave</Link></div>
      </div>
    </Shell>
  );

  if (view === "preview") return (
    <Shell>
      <div ref={top} tabIndex={-1} className="outline-none">
        <h1 className="font-serif text-3xl text-charcoal">Preview your listing</h1>
        <p className="mt-2 text-charcoal/80">Check everything looks right, then submit it for approval.</p>
        <div className="mt-5 space-y-4"><PreviewNotice /><ListingPreview draft={draft} />
          {submitError && <Alert>{submitError}</Alert>}
          {repository.mode === "local-prototype" && <Alert tone="info">Prototype mode: submitting records a receipt on this device only.</Alert>}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <Btn variant="secondary" onClick={() => goStep(1)}>Edit listing</Btn>
          <Btn onClick={submit} loading={submitting}>{submitting ? "Submitting…" : "Submit for approval"}</Btn>
        </div>
      </div>
    </Shell>
  );

  const [title, sub] = TITLES[step];
  return (
    <Shell>
      <Stepper current={step} />
      <div ref={top} tabIndex={-1} className="mt-8 outline-none">
        <h1 className="font-serif text-3xl text-charcoal">{title}</h1>
        <p className="mt-2 text-charcoal/80">{step === 3 && cat ? `Add your ${cat.offer.plural}. Fields adapt to ${cat.name}.` : sub}</p>
      </div>
      <form className="mt-6" noValidate onSubmit={(e) => { e.preventDefault(); next(); }}>
        {step === 1 && <StepCategory draft={draft} update={update} errors={errors} />}
        {step === 2 && <StepBusiness draft={draft} update={update} errors={errors} />}
        {step === 3 && <StepOffer draft={draft} update={update} errors={errors} />}
        {step === 4 && <StepAvailability draft={draft} update={update} errors={errors} />}
        {saveError && <div className="mt-4"><Alert>{saveError}</Alert></div>}
        {Object.keys(errors).length > 0 && <p role="alert" className="mt-4 text-sm text-danger">Please fix the highlighted fields to continue.</p>}
        <div className="mt-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step > 1 ? <Btn type="button" variant="secondary" onClick={() => goStep((step - 1) as 1 | 2 | 3)}><ArrowLeft size={16} aria-hidden />Back</Btn> : <span />}
            {step > 1 && <Btn type="button" variant="ghost" onClick={() => { setView("saved"); focusTop(); }} className="hidden sm:inline-flex"><Save size={15} aria-hidden />Save & continue later</Btn>}
          </div>
          <Btn type="submit">{step === 4 ? "Preview listing" : "Continue"}</Btn>
        </div>
        {step > 1 && <div className="mt-3 sm:hidden"><Btn type="button" variant="ghost" onClick={() => { setView("saved"); focusTop(); }} className="w-full"><Save size={15} aria-hidden />Save & continue later</Btn></div>}
        <p className="mt-4 text-center text-xs text-muted">Progress saves automatically on this device · Step {step} of {STEPS.length}</p>
      </form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-cream text-charcoal">
      <header className="border-b border-edge bg-cream/90">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
          <span className="text-lg font-semibold tracking-[0.28em]">UNIFAI</span>
          <Link href="/business" className="text-sm text-muted hover:text-charcoal">Exit</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-8 sm:py-12">{children}</main>
    </div>
  );
}
