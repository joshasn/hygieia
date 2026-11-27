import { PhoneMockup, HomeScreen } from "@/components/landing/PhoneMockup";
import { QrCode } from "@/components/landing/QrCode";
import { Reveal } from "@/components/landing/Reveal";
import { StoreButtons } from "@/components/landing/StoreButtons";
import { anyStoreLive } from "@/config/app-links";

export function DownloadSection({ id = "download", location = "download-section" }: { id?: string; location?: string }) {
  return (
    <section id={id} className="scroll-mt-24 bg-ink text-ivory overflow-hidden">
      <div className="container-x grid items-center gap-12 py-20 md:py-28 lg:grid-cols-[1.2fr_1fr]">
        <Reveal>
          <p className="eyebrow !text-ivory/60 mb-4">Download</p>
          <h2 className="display text-5xl md:text-7xl">Beauty starts here.</h2>
          <p className="mt-6 max-w-lg text-ivory/75">Download HYGIEIA and experience a better way to discover, book, and manage beauty services.</p>
          {!anyStoreLive && <p className="mt-4 inline-block border border-ivory/30 px-3 py-1.5 text-xs">The app is launching soon in the Philippines.</p>}
          <StoreButtons tone="light" location={location} className="mt-8" />
          <div className="mt-10 hidden md:flex items-center gap-5 text-ivory">
            <div className="bg-ivory p-2"><QrCode size={132} /></div>
            <p className="max-w-[14rem] text-sm text-ivory/70">Scan with your phone&apos;s camera to get the right version for your device.</p>
          </div>
          <p className="mt-6 text-sm text-ivory/70">Own a beauty business? Download the app, create an account, then set up your business workspace inside it.</p>
        </Reveal>
        <Reveal delay={120}><PhoneMockup tilt={3}><HomeScreen /></PhoneMockup></Reveal>
      </div>
    </section>
  );
}
