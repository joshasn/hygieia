import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "@/config/site";
import { Wordmark } from "@/components/ui/Wordmark";
import { manilaDay, requireWorkspace, type Workspace } from "@/lib/business";
import { businessLogout } from "../actions";
import { Shell, type NavSection } from "./Shell";

export const metadata: Metadata = { title: "Business workspace", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const ROLE = { owner: "Owner", manager: "Manager", staff: "Employee" } as const;

/** Same visibility rules as the mobile app. Presentation only: the database checks every read and write, and each page re-checks on the server. */
function sections(ws: Workspace, vertical: string): NavSection[] {
  const can = (p: string) => ws.permissions.includes(p);
  const help = { label: "Help & Support", seg: "help", icon: "help" };
  if (ws.role === "staff") return [{ title: "My workspace", items: [
    { label: "My Dashboard", seg: "", icon: "home" }, { label: "My Schedule", seg: "calendar", icon: "calendar" }, { label: "My Appointments", seg: "bookings", icon: "list" }, { label: "My Profile", seg: "profile", icon: "team" }, { label: "My Portfolio", seg: "portfolio", icon: "image" },
    ...(can("manage_portfolio") ? [{ label: "Inspiration Gallery", seg: "inspiration", icon: "image" }] : [])] },
    { title: "Account", items: [help] }];
  const owner = ws.role === "owner";
  // Same groups and names as the mobile app's workspace menu.
  return ([
    { title: "Workspace", items: [
      { label: "Overview", seg: "", icon: "home" }, { label: "Calendar", seg: "calendar", icon: "calendar" }, { label: "Bookings", seg: "bookings", icon: "list" },
      ...(can("view_all_appointments") ? [{ label: "Customers", seg: "customers", icon: "users" }] : []),
      ...(vertical === "food" || vertical === "shopping" ? [{ label: "Orders", seg: "orders", icon: "list" }] : []),
      ...(vertical === "services" ? [{ label: "Quote requests", seg: "quotes", icon: "list" }] : [])] },
    { title: "Business management", items: [
      ...(can("manage_services") ? [{ label: "Services", seg: "services", icon: "scissors" }] : []),
      { label: "Employees", seg: "staff", icon: "team" },
      ...(can("manage_business_settings") ? [{ label: "Business Profile", seg: "profile", icon: "store" }, { label: "Business Location", seg: "location", icon: "pin" }] : []),
      ...(can("manage_portfolio") ? [{ label: "Inspiration Gallery", seg: "inspiration", icon: "image" }] : [{ label: "My Portfolio", seg: "portfolio", icon: "image" }])] },
    { title: "Growth", items: [
      ...(owner || can("manage_business_settings") ? [{ label: "AI Receptionist", seg: "ai-receptionist", icon: "bot", soon: true }, { label: "AI Marketing", seg: "ai-marketing", icon: "megaphone", soon: true }, { label: "Promotions", seg: "promotions", icon: "tag", soon: true }] : []),
      ...(can("view_operational_analytics") || can("view_financials") ? [{ label: "Analytics", seg: "analytics", icon: "chart" }] : [])] },
    { title: "Account", items: [
      ...(can("view_financials") ? [{ label: "Payments & Transactions", seg: "payments", icon: "wallet" }] : []),
      ...(owner ? [{ label: "Subscription & Billing", seg: "billing", icon: "card" }] : []),
      ...(can("manage_business_settings") ? [{ label: "Settings", seg: "settings", icon: "settings" }] : []), help] },
  ] as NavSection[]).filter((s) => s.items.length);
}

export default async function BusinessLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, ws, workspaces, supabase } = await requireWorkspace(id);          // redirects unless the user is a member of THIS business
  if (ws.status === "suspended") return (
    <main className="min-h-screen grid place-items-center px-6"><div className="max-w-md"><Wordmark /><h1 className="display text-3xl mt-8">This business is suspended</h1>
      <p className="mt-3 text-stone">The workspace is unavailable until HYGIEIA lifts the suspension.</p><Link href="/business?pick=1" className="mt-6 inline-block underline">Back to your workspaces</Link></div></main>);
  const [{ data: n }, { count }, pending, vert] = await Promise.all([
    supabase.from("notifications").select("id, title, body, created_at, read_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(8),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null),
    supabase.from("appointments").select("id", { count: "exact", head: true }).eq("business_id", id).eq("status", "pending_payment").gte("starts_at", manilaDay().from),
    supabase.from("businesses").select("vertical").eq("id", id).maybeSingle(),
  ]);
  const vertical = (vert.data as { vertical?: string } | null)?.vertical ?? "beauty";
  const secs = sections(ws, vertical);
  for (const s of secs) for (const i of s.items) if (i.seg === "bookings" && (pending.count ?? 0) > 0 && ws.role !== "staff") i.badge = pending.count ?? 0;
  const notices = ((n ?? []) as { id: string; title: string; body: string | null; created_at: string; read_at: string | null }[]).map((x) => ({ id: x.id, title: x.title, body: x.body, created_at: x.created_at, read: !!x.read_at }));
  return (
    <Shell id={id} name={ws.name} roleLabel={ROLE[ws.role]} email={user.email ?? ""} sections={secs} switchTo={workspaces.map((w) => ({ id: w.business_id, name: w.name }))}
      notices={notices} unread={count ?? 0} supportEmail={SITE.company.contactEmail} logout={businessLogout}>{children}</Shell>
  );
}
