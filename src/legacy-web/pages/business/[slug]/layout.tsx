import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { getCurrentUser, requireMembership } from "@/lib/workspace";

const NAV = [
  ["", "Overview"], ["/profile", "Business profile"], ["/services", "Services"], ["/calendar", "Calendar"],
  ["/customers", "Customers"], ["/staff", "Staff"], ["/ai", "AI assistants"], ["/analytics", "Analytics"], ["/billing", "Billing"],
] as const;

/** Server-side membership gate. Non-members get a 404 — we don't reveal that the workspace exists. */
export default async function BusinessLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/business/${slug}`);
  const membership = await requireMembership(slug, user.id);
  if (!membership) notFound();

  return (
    <>
      <SiteHeader />
      <div className="container-x grid gap-10 py-10 lg:grid-cols-[14rem_1fr]">
        <aside>
          <p className="eyebrow">Workspace</p>
          <p className="display text-2xl mt-1 mb-6">{membership.business.name}</p>
          <nav aria-label="Business" className="flex lg:flex-col gap-1 overflow-x-auto text-sm">
            {NAV.map(([href, label]) => (
              <Link key={label} href={`/business/${slug}${href}`} className="px-3 py-2 whitespace-nowrap hover:bg-sand">{label}</Link>
            ))}
          </nav>
        </aside>
        <main>{children}</main>
      </div>
    </>
  );
}
