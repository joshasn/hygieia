import { notFound } from "next/navigation";
import { getCurrentUser, requireMembership } from "@/lib/workspace";
import { getEntitlements } from "@/lib/entitlements";

export const metadata = { title: "Business overview" };

const FEATURES: [string, string][] = [
  ["calendar", "Appointment calendar"], ["customer_management", "Customer management"],
  ["ai_receptionist", "AI receptionist"], ["ai_marketing", "AI marketing assistant"], ["analytics", "Analytics"],
];

export default async function BusinessOverview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  const m = user && (await requireMembership(slug, user.id));
  if (!m) notFound();
  const ent = await getEntitlements(m.business.id);

  return (
    <div>
      <h1 className="display text-4xl mb-2">Overview</h1>
      <p className="text-stone mb-10">Signed in as {m.role}. Plan: <span className="capitalize text-ink">{ent?.planCode ?? "none"}</span></p>
      <h2 className="eyebrow mb-4">Plan features (read from database entitlements)</h2>
      <ul className="divide-y divide-line border-y border-line max-w-xl">
        {FEATURES.map(([k, label]) => (
          <li key={k} className="flex justify-between py-3 text-sm">
            <span>{label}</span>
            <span className={ent?.has(k) ? "text-sage" : "text-stone"}>{ent?.has(k) ? "Included" : "Upgrade required"}</span>
          </li>
        ))}
      </ul>
      <p className="mt-10 text-sm text-stone max-w-xl">Profile, services, calendar, customers, staff, AI and analytics screens are scaffolded for Phase 2. Nothing here is simulated.</p>
    </div>
  );
}
