import "server-only";
import { cloudflareProvider, type ImageProvider } from "./engine";

/**
 * Provider selection is environment-driven; credentials never leave the server.
 *   STUDIO_PROVIDER            default "cloudflare" (the only adapter today; add new ones in engine.ts and switch here)
 *   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN   (token needs "Workers AI" permission)
 *   STUDIO_MODEL               default "@cf/black-forest-labs/flux-2-klein-4b"
 *   STUDIO_COST_PER_IMAGE_USD  estimated cost recorded per generation (default 0 while on the free allowance)
 * Returns null when not configured, so the API says so honestly instead of faking a result.
 */
export function getProvider(): ImageProvider | null {
  const name = process.env.STUDIO_PROVIDER ?? "cloudflare";
  if (name !== "cloudflare") return null;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID, apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) return null;
  const cost = Number(process.env.STUDIO_COST_PER_IMAGE_USD ?? "0");
  return cloudflareProvider({ accountId, apiToken, model: process.env.STUDIO_MODEL ?? "@cf/black-forest-labs/flux-2-klein-4b", estimatedCostUsd: Number.isFinite(cost) && cost >= 0 ? cost : 0 });
}
