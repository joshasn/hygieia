import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { getWorkspaces } from "@/lib/business";
import { businessLogout } from "./actions";

export const metadata: Metadata = { title: "Business workspace", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const ROLE = { owner: "Owner", manager: "Manager", staff: "Employee" } as const;

export default async function BusinessHome({ searchParams }: { searchParams: Promise<{ denied?: string; pick?: string }> }) {
  const { denied, pick } = await searchParams;
  const { user, workspaces } = await getWorkspaces();
  if (workspaces.length === 1 && !denied && !pick) redirect(`/business/${workspaces[0].business_id}`);
  return (
    <main className="min-h-screen grid place-items-center px-6 py-16">
      <div className="w-full max-w-lg">
        <Wordmark />
        <p className="eyebrow mt-10">Business workspace</p>
        <h1 className="display text-3xl mt-2">Your workspaces</h1>
        <p className="mt-2 text-sm text-stone">Signed in as {user.email}</p>
        {denied && <p role="alert" className="mt-5 border border-danger/40 px-4 py-3 text-sm text-danger">You don&apos;t have access to that business.</p>}
        {workspaces.length === 0 ? (
          <div className="mt-8 border border-line bg-paper p-6">
            <p className="font-medium">No business access yet</p>
            <p className="mt-2 text-sm text-stone">Your account isn&apos;t a member of any approved business. If you applied, you&apos;ll get access once the application is approved. If a business invited you, accept the invitation in the HYGIEIA app first.</p>
          </div>
        ) : (
          <ul className="mt-8 space-y-3">
            {workspaces.map((w) => (
              <li key={w.business_id}>
                <Link href={`/business/${w.business_id}`} className="flex items-center justify-between border border-line bg-paper p-5 hover:border-ink">
                  <span><span className="block font-medium">{w.name}</span><span className="block text-sm text-stone">{ROLE[w.role]}{w.status === "suspended" ? " · Suspended" : !w.is_published ? " · Not published" : ""}</span></span>
                  <span aria-hidden>›</span>
                </Link>
              </li>))}
          </ul>)}
        <form action={businessLogout} className="mt-8"><button className="text-sm underline underline-offset-4">Sign out</button></form>
      </div>
    </main>
  );
}
