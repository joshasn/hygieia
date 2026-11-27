import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { DownloadSection } from "@/components/landing/DownloadSection";

export const metadata: Metadata = { title: "About", description: "HYGIEIA is a Philippine beauty app connecting customers with beauty professionals.", alternates: { canonical: "/about" } };

export default function About() {
  return (
    <>
      <MarketingHeader />
      <main>
        <section className="container-x py-16 md:py-24 max-w-3xl">
          <p className="eyebrow mb-4">About</p>
          <h1 className="display text-5xl md:text-7xl">Beauty, made easier to find and to run.</h1>
          <div className="mt-8 space-y-5 text-lg text-ink/80 leading-relaxed">
            <p>HYGIEIA is a mobile app built for the Philippines. It connects customers with beauty professionals — from independent artists to premium salons — and gives beauty businesses the tools to manage and grow.</p>
            <p>We believe the right professional isn&apos;t always the most expensive one. Everyone is listed on equal terms, with transparent services and prices in pesos.</p>
          </div>
        </section>
        <DownloadSection location="about-page" />
      </main>
      <MarketingFooter />
    </>
  );
}
