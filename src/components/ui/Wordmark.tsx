import { SITE } from "@/config/site";

/** `brand="unifai"` for the shared account/sign-in surfaces; HYGIEIA (default) for the beauty marketing pages. */
export function Wordmark({ className = "", brand = "hygieia" }: { className?: string; brand?: "unifai" | "hygieia" }) {
  return <span className={`display text-2xl tracking-[0.32em] uppercase ${className}`}>{brand === "unifai" ? "UNIFAI" : SITE.name}</span>;
}
