"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, label, exact, soon }: { href: string; label: string; exact?: boolean; soon?: boolean }) {
  const p = usePathname();
  const active = exact ? p === href : p === href || p.startsWith(`${href}/`);
  if (soon) return <span className="flex min-h-10 items-center justify-between px-3 text-sm text-stone/70" aria-disabled>{label}<span className="text-[10px] uppercase tracking-wider">Soon</span></span>;
  return <Link href={href} aria-current={active ? "page" : undefined} className={`flex min-h-10 items-center px-3 text-sm ${active ? "bg-sand font-medium text-ink" : "text-stone hover:bg-ivory hover:text-ink"}`}>{label}</Link>;
}
