"use client";
import { useState, useTransition } from "react";
import { answerQuote } from "@/app/business/actions-orders";

export function QuoteActions({ businessId, quoteId, status }: { businessId: string; quoteId: string; status: string }) {
  const [amount, setAmount] = useState(""); const [err, setErr] = useState<string>(); const [pending, start] = useTransition();
  if (status === "closed" || status === "declined" || status === "accepted") return null;
  const go = (s: "quoted" | "declined" | "closed") => { setErr(undefined); start(async () => setErr((await answerQuote(businessId, quoteId, s, s === "quoted" ? Number(amount) : undefined))?.error)); };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-sm"><span className="sr-only">Quote amount in pesos</span>₱<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Quote amount" className="h-9 w-36 border border-line px-2 text-sm" /></label>
      <button disabled={pending || !amount} onClick={() => go("quoted")} className="h-9 border border-ink bg-ink px-3 text-sm text-ivory hover:bg-clay-dark disabled:opacity-50">Send quote</button>
      <button disabled={pending} onClick={() => go("declined")} className="h-9 border border-line px-3 text-sm text-stone hover:border-danger hover:text-danger disabled:opacity-50">Decline</button>
      {status === "quoted" && <button disabled={pending} onClick={() => go("closed")} className="h-9 border border-line px-3 text-sm text-stone hover:border-ink disabled:opacity-50">Close</button>}
      {err && <span role="alert" className="text-sm text-danger">{err}</span>}
    </div>
  );
}
