/**
 * Central place for HYGIEIA mobile app store destinations.
 *
 * To publish: set these in the host's environment (or .env.local) and redeploy —
 *   NEXT_PUBLIC_APP_STORE_URL   = https://apps.apple.com/ph/app/.../id123456789
 *   NEXT_PUBLIC_GOOGLE_PLAY_URL = https://play.google.com/store/apps/details?id=...
 *
 * Until a URL is set (or if it isn't a valid store URL), that platform is "coming-soon":
 * buttons render as disabled "Coming soon" and nothing links anywhere broken.
 */
export type StorePlatform = "ios" | "android";
export type StoreLink = { platform: StorePlatform; status: "live"; url: string } | { platform: StorePlatform; status: "coming-soon"; url: null };

function validStoreUrl(raw: string | undefined, hosts: string[]): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && hosts.includes(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

const make = (platform: StorePlatform, url: string | null): StoreLink =>
  url ? { platform, status: "live", url } : { platform, status: "coming-soon", url: null };

export const STORE_LINKS: Record<StorePlatform, StoreLink> = {
  ios: make("ios", validStoreUrl(process.env.NEXT_PUBLIC_APP_STORE_URL, ["apps.apple.com", "itunes.apple.com"])),
  android: make("android", validStoreUrl(process.env.NEXT_PUBLIC_GOOGLE_PLAY_URL, ["play.google.com"])),
};

export const anyStoreLive = STORE_LINKS.ios.status === "live" || STORE_LINKS.android.status === "live";
export const bothStoresLive = STORE_LINKS.ios.status === "live" && STORE_LINKS.android.status === "live";
