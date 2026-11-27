import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { SiteFooter } from "@/legacy-web/components/workspace/SiteFooter";
import { ButtonLink } from "@/components/ui/Button";
import { formatPHP } from "@/config/locale";
import { getPublicPlans } from "@/lib/plans";

export const metadata = { title: "For business" };

export default async function ForBusinessPage() {
  const plans = await getPublicPlans();
  return (
    <>
      <SiteHeader />
      <main className="container-x py-16">
        <p className="eyebrow mb-3">HYGIEIA for business</p>
        <h1 className="display text-5xl md:text-7xl max-w-3xl">Run your studio. Grow your clientele.</h1>
        <p className="mt-6 max-w-xl text-stone">Profile, services, calendar, customers and staff in one workspace. Same account you book with — switch any time.</p>
        <div className="mt-8"><ButtonLink href="/business/new">Create business workspace</ButtonLink></div>

        <h2 className="display text-3xl mt-20 mb-2">Plans</h2>
        <p className="text-xs text-stone mb-8">Proposed pricing for testing — not final.</p>
        {plans.length === 0 ? (
          <p className="text-stone">Plans load from the database once migrations have been applied.</p>
        ) : (
          <ul className="grid gap-px bg-line border border-line md:grid-cols-4">
            {plans.map((p) => (
              <li key={p.code} className="bg-ivory p-6">
                <p className="eyebrow">{p.name}</p>
                <p className="display text-3xl mt-3">{formatPHP(p.price_minor)}<span className="text-sm text-stone"> /mo</span></p>
                <p className="text-sm text-stone mt-3">{p.description}</p>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
