import type { Metadata } from "next";
import Link from "next/link";
import { adminLogout } from "@/app/admin/actions";
import { Wordmark } from "@/components/ui/Wordmark";
import { requireAdmin } from "@/lib/admin";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const { user, isSuper } = await requireAdmin();
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-paper">
        <div className="container-x flex h-16 items-center justify-between">
          <div className="flex items-center gap-6"><Link href="/admin/applications"><Wordmark className="!text-lg" /></Link><span className="eyebrow">Admin console</span><Link href="/admin/applications" className="text-sm">Applications</Link><Link href="/admin/reports" className="text-sm">Reports</Link></div>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-stone">{user.email} · {isSuper ? "admin" : "reviewer"}</span>
            <form action={adminLogout}><button className="underline underline-offset-4">Sign out</button></form>
          </div>
        </div>
      </header>
      <main className="container-x py-10">{children}</main>
    </div>
  );
}
