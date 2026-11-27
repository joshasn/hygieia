import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";

export const metadata: Metadata = { title: "Terms of Service", alternates: { canonical: "/terms" } };

export default function Terms() {
  return (
    <>
      <MarketingHeader />
      <main className="container-x max-w-3xl py-16 md:py-24">
        <p className="border border-clay/40 bg-sand/60 px-4 py-3 text-sm mb-8"><strong>Draft — pending legal review.</strong> Placeholder text only; have counsel replace it before launch.</p>
        <h1 className="display text-5xl mb-8">Terms of Service</h1>
        <div className="space-y-6 leading-relaxed text-ink/85">
          <p>By using this website or the HYGIEIA app you agree to these terms.</p>
          <h2 className="display text-2xl">The service</h2>
          <p>HYGIEIA connects customers with independent beauty businesses. Services are provided by those businesses, not by HYGIEIA.</p>
          <h2 className="display text-2xl">Accounts</h2>
          <p>You are responsible for your account and the accuracy of the information you provide.</p>
          <h2 className="display text-2xl">Changes</h2>
          <p>We may update these terms; continued use means you accept the updated terms.</p>
        </div>
      </main>
      <MarketingFooter />
    </>
  );
}
