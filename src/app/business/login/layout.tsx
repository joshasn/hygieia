import type { Metadata } from "next";

export const metadata: Metadata = { title: { absolute: "Business sign in · UNIFAI" }, robots: { index: false, follow: false } };

export default function BusinessLoginLayout({ children }: { children: React.ReactNode }) { return children; }
