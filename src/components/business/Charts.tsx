/** Accessible bar chart without a chart library. Values are real data passed in by the page. */
export function BarChart({ title, labels, values, format, highlightLast = true }: { title: string; labels: string[]; values: number[]; format: (n: number) => string; highlightLast?: boolean }) {
  const max = Math.max(1, ...values);
  const every = Math.ceil(values.length / 10);
  return (
    <figure>
      <figcaption className="sr-only">{title}: {labels.map((l, i) => `${l} ${format(values[i])}`).join(", ")}</figcaption>
      <div className="flex h-40 items-end gap-1" aria-hidden="true">
        {values.map((v, i) => (
          <div key={i} className="group relative flex h-full flex-1 flex-col justify-end" title={`${labels[i]}: ${format(v)}`}>
            <div className={`w-full ${highlightLast && i === values.length - 1 ? "bg-clay" : "bg-clay/40 group-hover:bg-clay/70"}`} style={{ height: `${v ? Math.max(3, (v / max) * 100) : 1}%` }} />
          </div>))}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-stone" aria-hidden="true">{labels.map((l, i) => <span key={i} className="flex-1 truncate text-center">{i % every === 0 ? l : ""}</span>)}</div>
    </figure>);
}
export function Card({ title, action, children, className = "" }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`border border-line bg-paper shadow-[0_1px_2px_rgba(27,24,22,.04)] ${className}`}>
      {title && <header className="flex items-center justify-between border-b border-line px-5 py-3"><h2 className="text-sm font-semibold">{title}</h2>{action}</header>}
      <div className="p-5">{children}</div>
    </section>);
}
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="bg-paper p-4 md:p-5"><dt className="text-xs text-stone">{label}</dt><dd className="mt-1.5 text-2xl font-semibold tracking-tight md:text-[1.7rem]">{value}</dd>{hint && <p className="mt-1 text-[11px] text-stone">{hint}</p>}</div>;
}
const TONE: Record<string, string> = { confirmed: "bg-sage/15 text-sage", completed: "bg-ink/10 text-ink", pending_payment: "bg-amber-100 text-amber-800", no_show: "bg-danger/10 text-danger", expired: "bg-sand text-stone",
  paid: "bg-sage/15 text-sage", pending: "bg-amber-100 text-amber-800", failed: "bg-danger/10 text-danger", refunded: "bg-sand text-stone", refund_pending: "bg-amber-100 text-amber-800", forfeited: "bg-danger/10 text-danger", none: "bg-sand text-stone" };
export function Badge({ status }: { status: string }) {
  const t = TONE[status] ?? (status.startsWith("cancelled") ? "bg-danger/10 text-danger" : "bg-sand text-stone");
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${t}`}>{status.replace(/_/g, " ")}</span>;
}
