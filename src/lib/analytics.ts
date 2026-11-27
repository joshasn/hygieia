"use client";

/**
 * Vendor-neutral download tracking. Pushes to window.dataLayer (Google Tag Manager),
 * calls window.gtag if present, and dispatches a DOM event — so any analytics tool can
 * subscribe later without touching components.
 */
export type DownloadEvent = { platform: "ios" | "android" | "qr"; location: string; status: "live" | "coming-soon" };

export function trackDownloadClick(e: DownloadEvent) {
  if (typeof window === "undefined") return;
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void };
  const payload = { event: "download_click", ...e };
  w.dataLayer?.push(payload);
  w.gtag?.("event", "download_click", e);
  window.dispatchEvent(new CustomEvent("hygieia:download", { detail: e }));
}
