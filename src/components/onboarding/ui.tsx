"use client";
import { useId, type ComponentProps, type ReactNode } from "react";
import { AlertCircle, Loader2 } from "lucide-react";

const cx = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(" ");

export function Field({ label, error, hint, optional, children, id }: { label: string; error?: string; hint?: string; optional?: boolean; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode; id?: string }) {
  const auto = useId(); const fid = id ?? auto; const mid = `${fid}-msg`;
  return (
    <div>
      <label htmlFor={fid} className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-charcoal">
        <span>{label}</span>{optional && <span className="text-xs font-normal text-muted">Optional</span>}
      </label>
      {children({ id: fid, "aria-invalid": !!error, "aria-describedby": error || hint ? mid : undefined })}
      {(error || hint) && (
        <p id={mid} role={error ? "alert" : undefined} className={cx("mt-1.5 flex items-start gap-1.5 text-xs", error ? "text-danger" : "text-muted")}>
          {error && <AlertCircle size={14} className="mt-px shrink-0" aria-hidden />}{error ?? hint}
        </p>
      )}
    </div>
  );
}

const control = "w-full rounded-xl border bg-card px-3.5 h-11 text-sm text-charcoal placeholder:text-muted/70 transition-colors focus:border-olive focus:outline-none focus:ring-2 focus:ring-olive/25 aria-[invalid=true]:border-danger";
export const TextInput = (p: ComponentProps<"input">) => <input {...p} className={cx(control, "border-edge", p.className)} />;
export const Select = (p: ComponentProps<"select">) => <select {...p} className={cx(control, "border-edge appearance-none bg-[length:1rem] pr-9", p.className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2377716a' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 0.75rem center" }} />;
export const TextArea = (p: ComponentProps<"textarea">) => <textarea {...p} className={cx(control, "h-auto min-h-24 py-3 border-edge", p.className)} />;

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl text-left disabled:opacity-50">
      <span><span className="block text-sm font-medium text-charcoal">{label}</span>{description && <span className="block text-xs text-muted">{description}</span>}</span>
      <span className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-olive" : "bg-edge")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost";
const btn: Record<BtnVariant, string> = {
  primary: "bg-olive text-white hover:bg-olive-dark",
  secondary: "border border-edge bg-card text-charcoal hover:border-olive",
  ghost: "text-muted hover:text-charcoal",
};
export function Btn({ variant = "primary", loading, children, className, ...p }: ComponentProps<"button"> & { variant?: BtnVariant; loading?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || loading} className={cx("inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-medium transition-colors disabled:opacity-60 disabled:pointer-events-none", btn[variant], className)}>
      {loading && <Loader2 size={16} className="animate-spin" aria-hidden />}{children}
    </button>
  );
}

export const Card = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cx("rounded-2xl border border-edge bg-card p-5 shadow-[0_1px_2px_rgba(38,36,31,0.04)] sm:p-7", className)}>{children}</div>;

export const Alert = ({ tone = "error", children }: { tone?: "error" | "info"; children: ReactNode }) => (
  <div role={tone === "error" ? "alert" : "status"} className={cx("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm", tone === "error" ? "border-danger/30 bg-danger/5 text-danger" : "border-olive/30 bg-olive-soft text-olive-dark")}>
    <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div>
  </div>
);
