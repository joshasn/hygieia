import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { requireWorkspace, type Workspace } from "@/lib/business";
import { businessLogout } from "../actions";
import { NavLink } from "./NavLink";

export const metadata: Metadata = { title: "Business workspace", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const ROLE = { owner: "Owner", manager: "Manager", staff: "Staff" } as const;

type Item = { label: string; seg: string; soon?: boolean };
/** Same visibility rules as the mobile app. Presentation only: the database checks every read and write. */
function nav(ws: Workspace): { title: string; items: Item[] }[] {
  const can = (p: string) => ws.permissions.includes(p);
  if (ws.role === "staff") return [{ title: "My workspace", items: [{ label: "My Dashboard", seg: "" }, { label: "My Appointments", seg: "bookings" }, { label: "My Schedule", seg: "calendar" }, { label: "My Profile", seg: "profile", soon: true }] }];
  return [
    { title: "Workspace", items: [{ label: "Overview", seg: "" }, { label: "Calendar", seg: "calendar" }, { label: "Bookings", seg: "bookings" },
      ...(can("view_all_appointments") ? [{ label: "Customers", seg: "customers", soon: true }] : [])] },
    { title: "Business management", items: [
      ...(can("manage_services") ? [{ label: "Services", seg: "services", soon: true }] : []),
      { label: "Staff Management", seg: "staff" },
      ...(can("manage_business_settings") ? [{ label: "Business Profile", seg: "profile", soon: true }] : [])] },
    { title: "Growth", items: [
      ...(can("manage_portfolio") ? [{ label: "Inspiration", seg: "inspiration", soon: true }] : []),
      ...(ws.role === "owner" || can("manage_business_settings") ? [{ label: "AI Receptionist", seg: "ai-receptionist", soon: true }, { label: "AI Marketing", seg: "ai-marketing", soon: true }] : []),
      ...(can("view_operational_analytics") || can("view_financials") ? [{ label: "Analytics", seg: "analytics", soon: true }] : [])] },
    { title: "Account", items: [
      ...(ws.role === "owner" ? [{ label: "Subscription & Billing", seg: "billing", soon: true }] : []),
      ...(can("manage_business_settings") ? [{ label: "Settings", seg: "settings", soon: true }] : [])] },
  ].filter((s) => s.items.length);
}

export default async function BusinessLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, ws, workspaces } = await requireWorkspace(id);          // redirects unless the user is a member of THIS business
  const base = `/business/${id}`;
  const sections = nav(ws);
  if (ws.status === "suspended") return (
    <main className="min-h-screen grid place-items-center px-6"><div className="max-w-md"><Wordmark /><h1 className="display text-3xl mt-8">This business is suspended</h1>
      <p className="mt-3 text-stone">The workspace is unavailable until HYGIEIA lifts the suspension.</p><Link href="/business?pick=1" className="mt-6 inline-block underline">Back to your workspaces</Link></div></main>);
  const side = (
    <>
      <div className="px-3"><Wordmark className="!text-lg" /></div>
      <div className="mt-6 border-y border-line px-3 py-4">
        <p className="truncate font-medium">{ws.name}</p>
        <p className="text-xs text-stone">{ROLE[ws.role]} · Business mode</p>
        {workspaces.length > 1 && <Link href="/business?pick=1" className="mt-2 inline-block text-xs underline underline-offset-4">Switch business</Link>}
      </div>
      <nav className="mt-4 flex-1 space-y-5 overflow-y-auto">
        {sections.map((s) => (
          <div key={s.title}><p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone">{s.title}</p>
            {s.items.map((i) => <NavLink key={i.label} href={i.seg ? `${base}/${i.seg}` : base} label={i.label} exact={!i.seg} soon={i.soon} />)}</div>))}
      </nav>
      <div className="border-t border-line px-3 pt-4 text-xs text-stone">
        <p className="truncate">{user.email}</p>
        <form action={businessLogout}><button className="mt-2 underline underline-offset-4">Sign out</button></form>
      </div>
    </>);
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-paper p-4 lg:sticky lg:top-0 lg:flex lg:h-screen">{side}</aside>
      <div className="min-w-0 flex-1">
        <details className="border-b border-line bg-paper lg:hidden">
          <summary className="flex h-14 cursor-pointer list-none items-center justify-between px-5"><span className="font-medium">{ws.name}</span><span className="text-sm text-stone">Menu</span></summary>
          <div className="flex flex-col p-4">{side}</div>
        </details>
        <main className="mx-auto max-w-6xl px-5 py-8 md:px-8">{children}</main>
      </div>
    </div>
  );
}
