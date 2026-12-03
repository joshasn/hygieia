import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MarketingHeader } from "@/components/landing/MarketingHeader";
import { MarketingFooter } from "@/components/landing/MarketingFooter";
import { formatPHMobile } from "@/config/locale";
import { createClient } from "@/utils/supabase/server";
import { logout } from "@/app/auth/actions";

export const metadata: Metadata = { title: "My account", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/account");
  const [{ data: profile }, { data: ws }] = await Promise.all([
    supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle(),
    supabase.rpc("my_workspaces"),
  ]);
  const hasBusiness = Array.isArray(ws) && ws.length > 0;
  return (
    <>
      <MarketingHeader />
      <main className="container-x py-14 max-w-2xl">
        <p className="eyebrow mb-3">My account</p>
        <h1 className="display text-4xl md:text-5xl">{profile?.full_name || "Welcome"}</h1>
        <dl className="mt-6 text-sm grid grid-cols-[8rem_1fr] gap-y-2">
          <dt className="text-stone">Email</dt><dd>{user.email}</dd>
          <dt className="text-stone">Mobile</dt><dd>{profile?.phone ? formatPHMobile(profile.phone) : "—"}</dd>
        </dl>
        <div className="mt-10 border border-line bg-paper p-6">
          <p className="font-medium">Booking and saved boards are in the app</p>
          <p className="mt-2 text-sm text-stone">Sign in to the HYGIEIA app with this same account to book appointments and keep your inspiration boards.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/#download" className="inline-flex h-10 items-center bg-ink px-5 text-sm text-ivory hover:bg-clay-dark">Get the app</Link>
            <Link href="/inspiration" className="inline-flex h-10 items-center border border-ink px-5 text-sm hover:bg-ink hover:text-ivory">Browse inspiration</Link>
            {hasBusiness && <Link href="/business" className="inline-flex h-10 items-center border border-ink px-5 text-sm hover:bg-ink hover:text-ivory">Business workspace</Link>}
          </div>
        </div>
        <form action={logout} className="mt-8"><button className="text-sm underline underline-offset-4">Sign out</button></form>
      </main>
      <MarketingFooter />
    </>
  );
}
