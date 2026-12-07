import { Check } from "lucide-react";
import { STEPS } from "@/lib/onboarding/registry";

export function Stepper({ current }: { current: number }) {
  return (
    <nav aria-label="Onboarding progress">
      <p className="mb-3 text-xs font-medium text-muted sm:hidden">Step {current} of {STEPS.length} · {STEPS[current - 1].label}</p>
      <ol className="flex items-center gap-2">
        {STEPS.map((s, i) => {
          const done = s.n < current, active = s.n === current;
          return (
            <li key={s.n} className="flex flex-1 items-center gap-2" aria-current={active ? "step" : undefined}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-medium ${done ? "bg-olive text-white" : active ? "border-2 border-olive text-olive-dark" : "border border-edge text-muted"}`}>
                {done ? <Check size={14} aria-label="Completed" /> : s.n}
              </span>
              <span className={`hidden text-sm sm:block ${active ? "font-medium text-charcoal" : "text-muted"}`}>{s.label}</span>
              {i < STEPS.length - 1 && <span className={`h-px flex-1 ${done ? "bg-olive" : "bg-edge"}`} aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
