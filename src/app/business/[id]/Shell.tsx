"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/business/Icon";

export type NavItem = { label: string; seg: string; icon: string; soon?: boolean; badge?: number };
export type NavSection = { title: string; items: NavItem[] };
export type Notice = { id: string; title: string; body: string | null; created_at: string; read: boolean };
type Props = {
  id: string; name: string; roleLabel: string; email: string; sections: NavSection[]; switchTo: { id: string; name: string }[];
  notices: Notice[]; unread: number; supportEmail: string; logout: () => Promise<void>; children: React.ReactNode;
};

/** The merchant-portal frame: collapsible sidebar, compact top bar, business switcher, search, notifications, help and user menu. */
export function Shell({ id, name, roleLabel, email, sections, switchTo, notices, unread, supportEmail, logout, children }: Props) {
  const path = usePathname(), router = useRouter();
  const [collapsed, setCollapsed] = useState(false), [drawer, setDrawer] = useState(false), [q, setQ] = useState("");
  const base = `/business/${id}`;
  const rel = path.replace(base, "").replace(/^\//, "").split("/")[0];
  const menu = "absolute right-0 top-full z-30 mt-1 w-72 border border-line bg-paper shadow-lg";

  const nav = (compact: boolean, close?: () => void) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-3" aria-label="Workspace">
      {sections.map((s) => (
        <div key={s.title}>
          {!compact && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone">{s.title}</p>}
          {s.items.map((i) => {
            const active = (i.seg || "") === rel;
            const cls = `group relative flex min-h-10 items-center gap-3 rounded-md px-3 text-sm ${compact ? "justify-center px-0" : ""}`;
            if (i.soon) return <span key={i.label} title={`${i.label} (coming soon)`} aria-disabled className={`${cls} text-stone/60`}><Icon name={i.icon} /> {!compact && <><span className="flex-1">{i.label}</span><span className="text-[10px] uppercase tracking-wider">Soon</span></>}</span>;
            return (
              <Link key={i.label} href={i.seg ? `${base}/${i.seg}` : base} onClick={close} title={compact ? i.label : undefined} aria-current={active ? "page" : undefined}
                className={`${cls} ${active ? "bg-sand font-medium text-ink" : "text-stone hover:bg-ivory hover:text-ink"}`}>
                {active && <span className="absolute inset-y-1.5 left-0 w-0.5 bg-clay" />}
                <Icon name={i.icon} />{!compact && <span className="flex-1">{i.label}</span>}
                {!!i.badge && <span className={`min-w-5 rounded-full bg-clay px-1.5 text-center text-[10px] font-semibold text-white ${compact ? "absolute right-1 top-1" : ""}`}>{i.badge}</span>}
              </Link>);
          })}
        </div>))}
    </nav>);

  return (
    <div className="flex min-h-screen flex-col bg-ivory">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-paper px-3 md:px-4">
        <button className="grid size-9 place-items-center hover:bg-ivory lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <button className="hidden size-9 place-items-center hover:bg-ivory lg:grid" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed(!collapsed)}><Icon name="panel" /></button>
        <Link href={base} className="display text-lg uppercase tracking-[0.3em]">Hygieia</Link>
        <details className="relative ml-1 hidden sm:block">
          <summary className="flex h-9 cursor-pointer list-none items-center gap-2 border border-line px-3 text-sm hover:border-ink"><span className="max-w-48 truncate font-medium">{name}</span><Icon name="chevron" size={14} /></summary>
          <div className={menu}>
            <p className="border-b border-line px-4 py-2 text-xs text-stone">Switch business</p>
            {switchTo.map((b) => <Link key={b.id} href={`/business/${b.id}`} className={`block px-4 py-2 text-sm hover:bg-ivory ${b.id === id ? "font-medium" : ""}`}>{b.name}{b.id === id ? " ✓" : ""}</Link>)}
            <p className="border-t border-line px-4 py-2 text-xs text-stone">Each business is one location. Multi-location groups aren&apos;t supported yet.</p>
          </div>
        </details>
        <form className="mx-auto hidden max-w-md flex-1 md:block" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`${base}/bookings?q=${encodeURIComponent(q.trim())}`); }}>
          <label className="flex h-9 items-center gap-2 border border-line bg-ivory px-3 text-sm focus-within:border-ink"><Icon name="search" size={16} className="text-stone" />
            <input className="w-full bg-transparent outline-none" placeholder="Search bookings by customer or reference" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bookings" /></label>
        </form>
        <div className="ml-auto flex items-center gap-1">
          <details className="relative">
            <summary className="relative grid size-9 cursor-pointer list-none place-items-center hover:bg-ivory" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}><Icon name="bell" />
              {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-clay px-1 text-center text-[10px] font-semibold text-white">{unread > 9 ? "9+" : unread}</span>}</summary>
            <div className={menu}>
              <p className="border-b border-line px-4 py-2 text-sm font-medium">Notifications</p>
              <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                {notices.length === 0 && <li className="px-4 py-6 text-sm text-stone">You&apos;re all caught up.</li>}
                {notices.map((n) => <li key={n.id} className="px-4 py-3 text-sm"><p className={n.read ? "" : "font-medium"}>{n.title}</p>{n.body && <p className="mt-0.5 text-xs text-stone">{n.body}</p>}
                  <p className="mt-1 text-[11px] text-stone">{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(n.created_at))}</p></li>)}
              </ul>
            </div>
          </details>
          <details className="relative">
            <summary className="grid size-9 cursor-pointer list-none place-items-center hover:bg-ivory" aria-label="Help and support"><Icon name="help" /></summary>
            <div className={menu}><div className="space-y-2 p-4 text-sm"><p className="font-medium">Help & support</p>
              <p className="text-stone">Bookings, employees, services and settings are all managed from this workspace and the HYGIEIA app.</p>
              {supportEmail ? <a className="underline" href={`mailto:${supportEmail}`}>{supportEmail}</a> : <p className="text-xs text-stone">A support contact hasn&apos;t been configured yet.</p>}</div></div>
          </details>
          <details className="relative">
            <summary className="flex h-9 cursor-pointer list-none items-center gap-2 px-2 hover:bg-ivory" aria-label="Account menu">
              <span className="grid size-7 place-items-center rounded-full bg-clay text-xs font-semibold uppercase text-white">{(email[0] ?? "?")}</span></summary>
            <div className={menu}>
              <div className="border-b border-line px-4 py-3 text-sm"><p className="truncate font-medium">{email}</p><p className="text-xs text-stone">{roleLabel} · Business mode</p></div>
              {switchTo.length > 1 && <Link href="/business?pick=1" className="block px-4 py-2 text-sm hover:bg-ivory">All my businesses</Link>}
              <form action={logout}><button className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-ivory"><Icon name="logout" size={16} />Sign out</button></form>
            </div>
          </details>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className={`sticky top-14 hidden h-[calc(100vh-3.5rem)] shrink-0 flex-col border-r border-line bg-paper transition-[width] lg:flex ${collapsed ? "w-16" : "w-64"}`}>{nav(collapsed)}</aside>
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <button className="absolute inset-0 bg-ink/40" aria-label="Close menu" onClick={() => setDrawer(false)} />
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-paper shadow-xl">
              <div className="flex h-14 items-center justify-between border-b border-line px-4"><span className="truncate font-medium">{name}</span><button aria-label="Close menu" onClick={() => setDrawer(false)}><Icon name="x" /></button></div>
              {nav(false, () => setDrawer(false))}
            </div>
          </div>)}
        <main className="min-w-0 flex-1 px-4 py-6 md:px-8"><div className="mx-auto max-w-[88rem]">{children}</div></main>
      </div>
    </div>
  );
}
