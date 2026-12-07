import type { Metadata } from "next";

export const metadata: Metadata = { title: { template: "%s · UNIFAI", default: "UNIFAI" }, openGraph: { siteName: "UNIFAI" } };

export default function UnifaiLayout({ children }: { children: React.ReactNode }) { return children; }
