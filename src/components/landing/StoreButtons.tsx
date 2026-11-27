"use client";
import { useEffect, useState } from "react";
import { STORE_LINKS, type StorePlatform } from "@/config/app-links";
import { trackDownloadClick } from "@/lib/analytics";

type Detected = StorePlatform | "desktop";

function detect(): Detected {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports as Macintosh with touch points.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

const META: Record<StorePlatform, { top: string; name: string; glyph: React.ReactNode }> = {
  ios: { top: "Download on the", name: "App Store",
    glyph: <svg viewBox="0 0 24 24" className="size-6" aria-hidden><circle cx="12" cy="13" r="7" fill="currentColor" /><path d="M12 6c0-2 1.5-3 3-3 0 2-1.2 3-3 3z" fill="currentColor" /></svg> },
  android: { top: "Get it on", name: "Google Play",
    glyph: <svg viewBox="0 0 24 24" className="size-6" aria-hidden><path d="M5 3l15 9-15 9z" fill="currentColor" /></svg> },
};

/**
 * Platform-aware store buttons. iPhone/iPad → App Store first & emphasised, Android → Google Play first,
 * desktop → both equal. Visitors can always pick either. Unpublished stores render as disabled "Coming soon".
 * NOTE: swap these for the official Apple/Google badge artwork (per their brand guidelines) when assets are available.
 */
export function StoreButtons({ location, tone = "dark", className = "" }: { location: string; tone?: "dark" | "light"; className?: string }) {
  const [platform, setPlatform] = useState<Detected>("desktop");
  useEffect(() => setPlatform(detect()), []);

  const order: StorePlatform[] = platform === "android" ? ["android", "ios"] : ["ios", "android"];
  const base = tone === "dark" ? "bg-ink text-ivory border-ink" : "bg-ivory text-ink border-ivory";

  return (
    <div className={`flex flex-col sm:flex-row gap-3 ${className}`}>
      {order.map((p, i) => {
        const link = STORE_LINKS[p];
        const primary = platform === "desktop" || i === 0;
        const m = META[p];
        const inner = (
          <>
            {m.glyph}
            <span className="text-left leading-tight">
              <span className="block text-[0.65rem] tracking-wide opacity-80">{link.status === "live" ? m.top : "Coming soon on"}</span>
              <span className="block text-lg font-medium -mt-0.5">{m.name}</span>
            </span>
          </>
        );
        const cls = `inline-flex items-center gap-3 h-14 px-5 border transition ${base} ${primary ? "" : "opacity-80 scale-[0.97]"}`;
        return link.status === "live" ? (
          <a key={p} href={link.url} target="_blank" rel="noopener noreferrer" className={`${cls} hover:opacity-90`}
             onClick={() => trackDownloadClick({ platform: p, location, status: "live" })} aria-label={`${m.top} ${m.name}`}>
            {inner}
          </a>
        ) : (
          <button key={p} type="button" aria-disabled="true" className={`${cls} cursor-not-allowed opacity-60`}
                  onClick={() => trackDownloadClick({ platform: p, location, status: "coming-soon" })}
                  title="The app hasn't been published yet">
            {inner}
          </button>
        );
      })}
    </div>
  );
}
