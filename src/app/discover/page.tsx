import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { DownloadSection } from "@/components/landing/DownloadSection";
import { PhoneMockup, DiscoverScreen, ProfileScreen } from "@/components/landing/PhoneMockup";
import { Reveal } from "@/components/landing/Reveal";
import { ImageSlot } from "@/components/ui/ImageSlot";
import { CATEGORIES } from "@/config/site";

export const metadata: Metadata = {
  title: "Discover HYGIEIA",
  description: "Explore beauty categories, portfolios and inspiration inside the HYGIEIA app — nails, lashes, hair, barbers, esthetics and more.",
  alternates: { canonical: "/discover" },
};

export default function DiscoverHygieia() {
  return (
    <>
      <MarketingHeader />
      <main>
        <section className="container-x grid items-center gap-12 py-16 md:py-24 lg:grid-cols-2">
          <Reveal>
            <p className="eyebrow mb-4">Discover HYGIEIA</p>
            <h1 className="display text-5xl md:text-7xl">Every look, every artist, one app.</h1>
            <p className="mt-6 max-w-lg text-lg text-ink/75">Search by category, location, service and price. Browse real portfolios, compare prices and find the professional who fits your style and budget — whether they work solo or lead a salon.</p>
          </Reveal>
          <Reveal delay={120}><div className="relative h-[30rem]">
            <PhoneMockup className="absolute left-1/2 top-0 -translate-x-[92%] !w-[13.5rem]" tilt={-4}><DiscoverScreen /></PhoneMockup>
            <PhoneMockup className="absolute left-1/2 top-10 -translate-x-[8%] !w-[13.5rem]" tilt={4}><ProfileScreen /></PhoneMockup>
          </div></Reveal>
        </section>
        <section className="container-x pb-24">
          <h2 className="display text-3xl md:text-5xl mb-8">Categories</h2>
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {CATEGORIES.map((c, i) => (
              <li key={c.slug}><ImageSlot alt={c.name} seed={i} ratio="aspect-[3/4]" label="" /><p className="display text-xl mt-3">{c.name}</p><p className="text-xs text-stone">{c.blurb}</p></li>))}
          </ul>
          <p className="mt-10 max-w-xl text-stone">Premium and affordable professionals sit side by side. HYGIEIA never ranks a business higher simply because it charges more.</p>
        </section>
        <DownloadSection location="discover-page" />
      </main>
      <MarketingFooter />
    </>
  );
}
