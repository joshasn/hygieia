"use client";
export function PrintButton() {
  return <button type="button" onClick={() => window.print()} className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive print:hidden">Print or save as PDF</button>;
}
