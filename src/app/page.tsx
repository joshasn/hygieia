import Link from "next/link";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { DownloadSection } from "@/components/landing/DownloadSection";
import { StoreButtons } from "@/components/landing/StoreButtons";
import { Reveal } from "@/components/landing/Reveal";
import { Faq, FAQS } from "@/components/landing/Faq";
import { PhoneMockup, HomeScreen, DiscoverScreen, ProfileScreen, BusinessScreen } from "@/components/landing/PhoneMockup";
import { ImageSlot } from "@/components/ui/ImageSlot";
import { SITE } from "@/config/site";

const faqLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
const orgLd = { "@context": "https://schema.org", "@type": "Organization", name: SITE.name, url: SITE.url };

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([orgLd, faqLd]) }} />
      <MarketingHeader />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0"><ImageSlot alt="Beauty photography" ratio="h-full" seed={4} label="Hero photography — replace with licensed image" priority /></div>
          <div className="absolute inset-0 bg-gradient-to-r from-ivory via-ivory/80 to-transparent lg:via-ivory/55" />
          <div className="container-x relative grid items-center gap-10 py-16 md:py-24 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="eyebrow mb-5">The beauty app for the Philippines</p>
              <h1 className="display text-5xl sm:text-6xl md:text-8xl">Your Beauty World, All in One App.</h1>
              <p className="mt-6 max-w-xl text-lg text-ink/75">Discover beauty professionals, explore new styles, book appointments, and grow your beauty business with HYGIEIA.</p>
              <StoreButtons location="hero" className="mt-9" />
            </div>
            <div className="relative h-[27rem] sm:h-[32rem]">
              <PhoneMockup className="absolute left-1/2 top-0 -translate-x-[88%] hidden sm:block !w-[14rem] opacity-95" tilt={-6}><DiscoverScreen /></PhoneMockup>
              <PhoneMockup className="absolute left-1/2 top-6 -translate-x-1/2 sm:translate-x-[-8%] z-10" tilt={0}><HomeScreen /></PhoneMockup>
            </div>
          </div>
        </section>

        {/* What it does */}
        <section className="container-x py-20 md:py-28">
          <Reveal><h2 className="display text-4xl md:text-6xl max-w-3xl">One app for discovering, booking and growing beauty.</h2></Reveal>
          <div className="mt-12 grid gap-px bg-line border border-line md:grid-cols-3">
            {[["Discover", "Find beauty professionals near you, browse portfolios and compare services and prices — from independent artists to premium salons."],
              ["Book", "Choose a service, pick a time and manage every appointment in one place."],
              ["Grow", "Beauty businesses run appointments, customers, staff and performance from the same app, with AI assistants on the way."]].map(([t, d], i) => (
              <Reveal key={t} delay={i * 100} className="bg-ivory p-8 md:p-10"><p className="eyebrow">0{i + 1}</p><h3 className="display text-3xl mt-3">{t}</h3><p className="mt-3 text-stone">{d}</p></Reveal>
            ))}
          </div>
        </section>

        {/* Customers */}
        <section className="bg-sand/60 overflow-hidden">
          <div className="container-x grid items-center gap-14 py-20 md:py-28 lg:grid-cols-2">
            <Reveal className="order-2 lg:order-1"><div className="relative h-[30rem]">
              <PhoneMockup className="absolute left-1/2 top-0 -translate-x-[92%] !w-[13.5rem]" tilt={-4}><DiscoverScreen /></PhoneMockup>
              <PhoneMockup className="absolute left-1/2 top-10 -translate-x-[8%] !w-[13.5rem]" tilt={4}><ProfileScreen /></PhoneMockup>
            </div></Reveal>
            <Reveal className="order-1 lg:order-2">
              <p className="eyebrow mb-4">For customers</p>
              <h2 className="display text-4xl md:text-6xl">Find your next favourite beauty experience.</h2>
              <ul className="mt-8 space-y-4 text-lg">
                {["Discover beauty professionals", "Browse portfolios and services", "Explore personalized AI Inspiration", "Book appointments", "Manage your bookings"].map((x) => (
                  <li key={x} className="flex gap-4 border-b border-line pb-4"><span className="text-clay">—</span>{x}</li>))}
              </ul>
              <p className="mt-3 text-xs text-stone">AI Inspiration is rolling out in stages after launch.</p>
              <Link href="/#download" className="mt-8 inline-flex h-12 items-center bg-ink px-7 text-sm text-ivory hover:bg-clay-dark transition-colors">Download App</Link>
            </Reveal>
          </div>
        </section>

        {/* Business */}
        <section className="container-x grid items-center gap-14 py-20 md:py-28 lg:grid-cols-2">
          <Reveal>
            <p className="eyebrow mb-4">For beauty businesses</p>
            <h2 className="display text-4xl md:text-6xl">Your business deserves more than just bookings.</h2>
            <ul className="mt-8 grid gap-x-8 gap-y-3 sm:grid-cols-2 text-lg">
              {["Manage appointments", "Organize customers", "Manage services and staff", "Showcase your portfolio", "AI-powered business assistants", "Track business performance"].map((x) => (
                <li key={x} className="border-b border-line pb-3">{x}</li>))}
            </ul>
            <p className="mt-4 text-sm text-stone">One HYGIEIA app — create your account, then set up your business workspace inside it.</p>
            <Link href="/#download" className="mt-8 inline-flex h-12 items-center border border-ink px-7 text-sm hover:bg-ink hover:text-ivory transition-colors">Grow Your Business with HYGIEIA</Link>
          </Reveal>
          <Reveal delay={120}><div className="relative h-[30rem]">
            <PhoneMockup className="absolute left-1/2 top-0 -translate-x-1/2" tilt={2}><BusinessScreen /></PhoneMockup>
          </div></Reveal>
        </section>

        {/* AI */}
        <section className="border-y border-line bg-sand/40">
          <div className="container-x py-20 md:py-24">
            <Reveal><p className="eyebrow mb-4">AI-powered</p><h2 className="display text-4xl md:text-6xl max-w-3xl">Smarter beauty, built in.</h2></Reveal>
            <div className="mt-12 grid gap-8 md:grid-cols-3">
              {[["AI Inspiration", "Discover looks suited to your taste and find the professionals who create them."],
                ["AI receptionist", "Answers common questions and helps clients find a time, so you can stay focused on your craft."],
                ["AI marketing assistant", "Helps businesses craft posts and promotions that fit their style."]].map(([t, d], i) => (
                <Reveal key={t} delay={i * 100}><span className="eyebrow border border-line px-2 py-1">Coming soon</span><h3 className="display text-2xl mt-4">{t}</h3><p className="mt-2 text-stone">{d}</p></Reveal>))}
            </div>
          </div>
        </section>

        <DownloadSection />

        <section className="container-x py-20 md:py-28 grid gap-12 lg:grid-cols-[1fr_1.6fr]">
          <h2 className="display text-4xl md:text-6xl">Questions, answered.</h2>
          <Faq />
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
