import type { ComponentProps } from "react";

const input =
  "w-full h-12 bg-paper border border-line px-4 text-sm placeholder:text-stone/70 focus:border-ink outline-none";

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="eyebrow block mb-2">{label}</span>
      {children}
      {hint && !error && <span className="block mt-1.5 text-xs text-stone">{hint}</span>}
      {error && <span role="alert" className="block mt-1.5 text-xs text-danger">{error}</span>}
    </label>
  );
}

export function TextInput(props: ComponentProps<"input">) {
  return <input {...props} className={`${input} ${props.className ?? ""}`} />;
}

export function Select({ className, ...p }: ComponentProps<"select">) {
  return <select {...p} className={`${input} ${className ?? ""}`} />;
}

export function FormMessage({ kind, children }: { kind: "error" | "success"; children: React.ReactNode }) {
  return (
    <p role={kind === "error" ? "alert" : "status"}
       className={`text-sm px-4 py-3 border ${kind === "error" ? "border-danger/40 text-danger" : "border-sage/40 text-sage"}`}>
      {children}
    </p>
  );
}
