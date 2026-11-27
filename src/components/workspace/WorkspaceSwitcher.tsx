import Link from "next/link";
import type { Membership } from "@/lib/workspace";

/**
 * Switch between the personal (customer) experience and any business workspaces without signing out.
 * Switching is plain navigation; access to /business/[slug] is re-verified server-side on every request.
 */
export function WorkspaceSwitcher({ name, memberships, signOut }: { name: string; memberships: Membership[]; signOut: () => Promise<void> }) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none h-10 px-4 inline-flex items-center border border-current/40 max-w-[12rem] truncate">{name}</summary>
      <div className="absolute right-0 mt-2 w-72 bg-paper text-ink border border-line shadow-sm z-30">
        <p className="eyebrow px-4 pt-4 pb-2">Personal</p>
        <Link href="/account" className="block px-4 py-2 hover:bg-sand">My bookings &amp; favorites</Link>
        <p className="eyebrow px-4 pt-4 pb-2">Business workspaces</p>
        {memberships.length === 0 && <p className="px-4 pb-2 text-stone text-xs">You don&apos;t manage a business yet.</p>}
        {memberships.map((m) => (
          <Link key={m.business.id} href={`/business/${m.business.slug}`} className="flex justify-between px-4 py-2 hover:bg-sand">
            <span className="truncate">{m.business.name}</span><span className="text-xs text-stone capitalize">{m.role}</span>
          </Link>
        ))}
        <Link href="/business/new" className="block px-4 py-2 hover:bg-sand">+ Create business workspace</Link>
        <form action={signOut} className="border-t border-line mt-2">
          <button className="w-full text-left px-4 py-3 hover:bg-sand">Sign out</button>
        </form>
      </div>
    </details>
  );
}
