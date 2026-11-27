import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { DownloadSection } from "@/components/landing/DownloadSection";
import { MarketingFooter } from "@/components/landing/MarketingFooter";

export const metadata: Metadata = { title: "Email verified", robots: { index: false } };

export default function Verified() {
  return (
    <>
      <MarketingHeader />
      <main>
        <section className="container-x py-20 max-w-2xl">
          <p className="eyebrow mb-4">All set</p>
          <h1 className="display text-5xl">Your email is verified.</h1>
          <p className="mt-5 text-lg text-ink/75">Return to the HYGIEIA app and sign in to continue. Don&apos;t have the app yet? Download it below.</p>
        </section>
        <DownloadSection location="verified-page" />
      </main>
      <MarketingFooter />
    </>
  );
}
