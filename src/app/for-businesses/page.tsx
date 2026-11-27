import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { DownloadSection } from "@/components/landing/DownloadSection";
import { PhoneMockup, BusinessScreen } from "@/components/landing/PhoneMockup";
import { Reveal } from "@/components/landing/Reveal";

export const metadata: Metadata = {
  title: "For Businesses",
  description: "Run your beauty business from the HYGIEIA app: appointments, customers, services, staff, portfolio and performance.",
  alternates: { canonical: "/for-businesses" },
};

const FEATURES = [
  ["Appointments", "A clear calendar for every booking and every team member."],
  ["Customers", "Keep client details and history organised in one place."],
  ["Services & staff", "Set your services and prices, and manage who does what."],
  ["Portfolio", "Showcase your best work and curate your own inspiration gallery."],
  ["AI assistants", "Receptionist and marketing helpers — rolling out in stages."],
  ["Performance", "Understand how your business is growing."],
];

export default function ForBusinesses() {
  return (
    <>
      <MarketingHeader />
      <main>
        <section className="container-x grid items-center gap-12 py-16 md:py-24 lg:grid-cols-2">
          <Reveal>
            <p className="eyebrow mb-4">For businesses</p>
            <h1 className="display text-5xl md:text-7xl">Your business deserves more than just bookings.</h1>
            <p className="mt-6 max-w-lg text-lg text-ink/75">There&apos;s one HYGIEIA app. Download it, create your account, then create your business workspace inside the app — and switch between personal and business without signing out.</p>
          </Reveal>
          <Reveal delay={120}><PhoneMockup tilt={2}><BusinessScreen /></PhoneMockup></Reveal>
        </section>
        <section className="container-x pb-24">
          <div className="grid gap-px border border-line bg-line md:grid-cols-3">
            {FEATURES.map(([t, d]) => <div key={t} className="bg-ivory p-8"><h2 className="display text-2xl">{t}</h2><p className="mt-2 text-stone">{d}</p></div>)}
          </div>
          <p className="mt-6 text-xs text-stone">Plans and pricing will be announced before launch.</p>
        </section>
        <DownloadSection location="for-businesses-page" />
      </main>
      <MarketingFooter />
    </>
  );
}
