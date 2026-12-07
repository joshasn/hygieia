import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";
import { browse } from "@/lib/inspiration-public";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = ["", "/hygieia", "/discover", "/inspiration", "/for-businesses", "/about", "/privacy", "/terms"].map((p) => ({ url: `${SITE.url}${p}`, changeFrequency: "monthly", priority: p === "" ? 1 : 0.6 }));
  // Only published posts of published businesses come back from the database function; capped so the file stays small.
  const posts = await browse({ limit: 500 }).catch(() => []);
  return [...pages, ...posts.map((p) => ({ url: `${SITE.url}/inspiration/${p.id}`, lastModified: p.published_at ?? undefined, changeFrequency: "monthly" as const, priority: 0.5 }))];
}
