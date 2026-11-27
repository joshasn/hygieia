import { notFound } from "next/navigation";
import { getCurrentUser, requireMembership } from "@/lib/workspace";

const SECTIONS: Record<string, string> = {
  profile: "Business profile", services: "Services & pricing", calendar: "Appointment calendar", customers: "Customers",
  staff: "Staff", ai: "AI assistants", analytics: "Analytics", billing: "Subscription & billing",
};

export default async function SectionPlaceholder({ params }: { params: Promise<{ slug: string; section: string }> }) {
  const { slug, section } = await params;
  const title = SECTIONS[section];
  const user = await getCurrentUser();
  if (!title || !user || !(await requireMembership(slug, user.id))) notFound();
  return (
    <div>
      <h1 className="display text-4xl mb-4">{title}</h1>
      <p className="border border-dashed border-line p-8 text-stone max-w-xl">Not built yet — planned for Phase 2. This route is already protected by server-side membership checks and database RLS.</p>
    </div>
  );
}
