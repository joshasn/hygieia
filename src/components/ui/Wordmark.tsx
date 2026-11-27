import { SITE } from "@/config/site";

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`display text-2xl tracking-[0.32em] uppercase ${className}`}>{SITE.name}</span>;
}
