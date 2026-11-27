import type { Metadata } from "next";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { SITE } from "@/config/site";

export const metadata: Metadata = { title: "Privacy Policy", alternates: { canonical: "/privacy" } };

export default function Privacy() {
  return (
    <>
      <MarketingHeader />
      <main className="container-x max-w-3xl py-16 md:py-24">
        <p className="border border-clay/40 bg-sand/60 px-4 py-3 text-sm mb-8"><strong>Draft — pending legal review.</strong> This placeholder must be reviewed by counsel (including Philippine Data Privacy Act of 2012 requirements) before the app launches.</p>
        <h1 className="display text-5xl mb-8">Privacy Policy</h1>
        <div className="space-y-6 leading-relaxed text-ink/85">
          <p>This policy describes how {SITE.company.legalName || "HYGIEIA"} (&quot;HYGIEIA&quot;) handles personal information collected through this website and the HYGIEIA mobile app.</p>
          <h2 className="display text-2xl">Information we collect</h2>
          <p>This website: standard technical data (such as device type and pages visited) and download-button interactions, used to understand how people find the app. The app: account details (name, email, mobile number), booking and business information you provide.</p>
          <h2 className="display text-2xl">How we use it</h2>
          <p>To provide and improve the service, secure accounts, and communicate with you. We do not sell personal information.</p>
          <h2 className="display text-2xl">Your rights</h2>
          <p>You may request access, correction or deletion of your personal information{SITE.company.contactEmail ? <> by contacting <a className="underline" href={`mailto:${SITE.company.contactEmail}`}>{SITE.company.contactEmail}</a></> : " using the contact details published here at launch"}.</p>
        </div>
      </main>
      <MarketingFooter />
    </>
  );
}
