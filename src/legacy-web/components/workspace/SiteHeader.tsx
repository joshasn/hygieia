import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { ButtonLink } from "@/components/ui/Button";
import { MAIN_NAV } from "@/config/site";
import { getCurrentUser, getMemberships } from "@/lib/workspace";
import { logout } from "@/app/auth/actions";
import { WorkspaceSwitcher } from "@/legacy-web/components/workspace/WorkspaceSwitcher";

export async function SiteHeader({ tone = "light" }: { tone?: "light" | "overlay" }) {
  const user = await getCurrentUser();
  const memberships = user ? await getMemberships(user.id) : [];
  return (
    <header className={tone === "overlay" ? "absolute inset-x-0 top-0 z-20 text-ivory" : "border-b border-line bg-ivory"}>
      <div className="container-x flex h-20 items-center justify-between gap-6">
        <Link href="/" aria-label="HYGIEIA home"><Wordmark /></Link>
        <nav aria-label="Main" className="hidden md:flex gap-8 text-sm">
          {MAIN_NAV.map((n) => <Link key={n.href} href={n.href} className="hover:underline underline-offset-8">{n.label}</Link>)}
        </nav>
        <div className="flex items-center gap-3 text-sm">
          {user ? (
            <WorkspaceSwitcher name={user.user_metadata?.full_name || user.email || "Account"} memberships={memberships} signOut={logout} />
          ) : (
            <>
              <Link href="/login" className="hover:underline underline-offset-8">Sign in</Link>
              <ButtonLink href="/register" variant="secondary" className="!h-10 !px-5 hidden sm:inline-flex">Join</ButtonLink>
            </>
          )}
        </div>
      </div>
      <nav aria-label="Mobile" className="md:hidden container-x flex gap-5 overflow-x-auto pb-3 text-sm">
        {MAIN_NAV.map((n) => <Link key={n.href} href={n.href} className="whitespace-nowrap">{n.label}</Link>)}
      </nav>
    </header>
  );
}
