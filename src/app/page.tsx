import Link from "next/link";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { StoreButtons } from "@/components/landing/StoreButtons";
import { SITE } from "@/config/site";

const orgLd = { "@context": "https://schema.org", "@type": "Organization", name: SITE.name, url: SITE.url };
const LOOKS = ["Nails", "Hair", "Lashes", "Tattoos"];

/** Deliberately simple, like the app's home: one idea, one action. */
export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgLd) }} />
      <MarketingHeader />
      <main>
        <section className="container-x flex min-h-[70vh] flex-col items-center justify-center py-20 text-center">
          <p className="eyebrow mb-5">The beauty app for the Philippines</p>
          <h1 className="display text-5xl sm:text-6xl md:text-8xl">Find your style.<br />Find your artist.</h1>
          <p className="mt-6 max-w-xl text-lg text-ink/75">Explore real work from local professionals, create your own look, and book.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {LOOKS.map((x) => <Link key={x} href="/inspiration" className="border border-line px-5 py-2 text-sm hover:bg-ink hover:text-ivory transition-colors">{x}</Link>)}
          </div>
          <StoreButtons location="hero" className="mt-10 justify-center" />
        </section>
      </main>
      <MarketingFooter />
    </>
  );
}
