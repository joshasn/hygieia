import { SITE } from "@/config/site";
import { requireWorkspace } from "@/lib/business";

const TIPS: [string, string][] = [
  ["How do bookings get confirmed?", "Customers book open times and get an instant confirmation. If a deposit is required, the booking is confirmed once the payment is verified."],
  ["Who can see what?", "Owners and managers see the whole business. Employees see only their own schedule and appointments."],
  ["How do I change someone's access?", "Open Employees, choose Edit access on their card, then adjust role and permissions."],
  ["A customer can't find a time", "Check business hours, the professional's schedule, blocked dates and the minimum booking notice in Settings."],
];
export default async function Help({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireWorkspace(id);
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Help & Support</h1>
      <p className="text-sm text-stone">Quick answers about running your workspace</p>
      <div className="mt-6 space-y-3">{TIPS.map(([q, a]) => <div key={q} className="border border-line bg-paper p-5"><p className="text-sm font-semibold">{q}</p><p className="mt-1 text-sm text-stone">{a}</p></div>)}</div>
      <p className="mt-6 text-xs text-stone">{SITE.company.contactEmail ? <>Need more help? <a className="underline" href={`mailto:${SITE.company.contactEmail}`}>{SITE.company.contactEmail}</a></> : "Live chat and email support are not available yet."}</p>
    </div>
  );
}
