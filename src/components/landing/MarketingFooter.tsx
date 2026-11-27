import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { SITE, MAIN_NAV } from "@/config/site";

export function MarketingFooter() {
  const { legalName, address, contactEmail } = SITE.company;
  return (
    <footer className="border-t border-line bg-sand/50">
      <div className="container-x py-16 grid gap-12 md:grid-cols-4">
        <div className="md:col-span-2">
          <Wordmark />
          <p className="mt-4 max-w-sm text-sm text-stone">The Philippine beauty app — discover professionals, book appointments, and grow your beauty business.</p>
        </div>
        <div>
          <p className="eyebrow mb-4">Explore</p>
          <ul className="space-y-2 text-sm">
            {MAIN_NAV.map((n) => <li key={n.href}><Link href={n.href} className="hover:underline">{n.label}</Link></li>)}
            <li><Link href="/#download" className="hover:underline">Download App</Link></li>
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">Company</p>
          <ul className="space-y-2 text-sm">
            <li><Link href="/privacy" className="hover:underline">Privacy Policy</Link></li>
            <li><Link href="/terms" className="hover:underline">Terms of Service</Link></li>
            {contactEmail && <li><a href={`mailto:${contactEmail}`} className="hover:underline">{contactEmail}</a></li>}
          </ul>
          {(legalName || address) && <p className="mt-4 text-xs text-stone">{legalName}{legalName && address ? " · " : ""}{address}</p>}
        </div>
      </div>
      <div className="border-t border-line"><p className="container-x py-5 text-xs text-stone">© {new Date().getFullYear()} HYGIEIA · Philippines</p></div>
    </footer>
  );
}
