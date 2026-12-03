import {
  BriefcaseBusiness, CalendarCheck, CalendarDays, ChartNoAxesCombined, CircleHelp, CreditCard, Headset, Images, LayoutDashboard, MapPin, Megaphone, Settings, UserRound, Users, type LucideIcon,
} from "lucide-react-native";
import type { WorkspaceInfo } from "../lib/data";

export type NavItem = { key: string; label: string; icon: LucideIcon; segment: string; soon?: boolean };
export type NavSection = { title: string; items: NavItem[] };

/**
 * The workspace navigation, filtered by what this person may do in THIS business.
 * Presentation only: every action is re-checked by the database (RLS and permission functions).
 */
export function buildNav(ws: WorkspaceInfo): NavSection[] {
  const can = (p: string) => ws.permissions.includes(p);
  const owner = ws.role === "owner";
  if (ws.role === "staff") {
    return [{ title: "My workspace", items: [
      { key: "dashboard", label: "My Dashboard", icon: LayoutDashboard, segment: "" },
      { key: "schedule", label: "My Schedule", icon: CalendarDays, segment: "calendar" },
      { key: "appointments", label: "My Appointments", icon: CalendarCheck, segment: "bookings" },
      { key: "profile", label: "My Profile", icon: UserRound, segment: "more" },
      { key: "portfolio", label: "My Portfolio", icon: Images, segment: "portfolio" },
      ...(can("manage_portfolio") ? [{ key: "inspiration", label: "Inspiration Gallery", icon: Images, segment: "inspiration" }] : []),
    ] }, { title: "Account", items: [{ key: "help", label: "Help & Support", icon: CircleHelp, segment: "help" }] }];
  }
  const sections: NavSection[] = [
    { title: "Workspace", items: [
      { key: "overview", label: "Overview", icon: LayoutDashboard, segment: "" },
      { key: "calendar", label: "Calendar", icon: CalendarDays, segment: "calendar" },
      { key: "bookings", label: "Bookings", icon: CalendarCheck, segment: "bookings" },
      ...(can("view_all_appointments") ? [{ key: "customers", label: "Customers", icon: Users, segment: "customers" }] : []),
    ] },
    { title: "Business management", items: [
      ...(can("manage_services") ? [{ key: "services", label: "Services", icon: BriefcaseBusiness, segment: "services" }] : []),
      { key: "staff", label: "Employees", icon: UserRound, segment: "staff" },
      ...(can("manage_business_settings") ? [{ key: "profile", label: "Business Profile", icon: BriefcaseBusiness, segment: "profile" }] : []),
      ...(can("manage_business_settings") ? [{ key: "location", label: "Business Location", icon: MapPin, segment: "location" }] : []),
    ] },
    { title: "Growth", items: [
      ...(owner || can("manage_business_settings") ? [
        { key: "ai-receptionist", label: "AI Receptionist", icon: Headset, segment: "ai-receptionist", soon: true },
        { key: "ai-marketing", label: "AI Marketing", icon: Megaphone, segment: "ai-marketing", soon: true }] : []),
      ...(can("manage_portfolio") ? [{ key: "inspiration", label: "Inspiration Gallery", icon: Images, segment: "inspiration" }] : [{ key: "portfolio", label: "My Portfolio", icon: Images, segment: "portfolio" }]),
      ...(can("view_operational_analytics") || can("view_financials") ? [{ key: "analytics", label: "Analytics", icon: ChartNoAxesCombined, segment: "analytics" }] : []),
    ] },
    { title: "Account", items: [
      ...(owner ? [{ key: "billing", label: "Subscription & Billing", icon: CreditCard, segment: "billing" }] : []),
      ...(can("manage_business_settings") || can("manage_staff_schedules") || can("approve_time_off") ? [{ key: "settings", label: "Settings", icon: Settings, segment: "settings" }] : []),
      { key: "help", label: "Help & Support", icon: CircleHelp, segment: "help" },
    ] },
  ];
  return sections.filter((s) => s.items.length > 0);
}
