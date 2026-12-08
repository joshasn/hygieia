import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { UnifaiShell } from "@/components/unifai/Shell";
import { formatPHMobile } from "@/config/locale";
import { createClient } from "@/utils/supabase/server";
import { logout } from "@/app/auth/actions";

export const metadata: Metadata = { title: { absolute: "My account · UNIFAI" }, robots: { index: false, follow: false } };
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
    <UnifaiShell>
      <div className="max-w-2xl">
        <p className="text-xs uppercase tracking-[0.18em] text-muted">My account</p>
        <h1 className="mt-2 font-serif text-4xl text-charcoal">{profile?.full_name || "Welcome"}</h1>
        <dl className="mt-6 grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Email</dt><dd>{user.email}</dd>
          <dt className="text-muted">Mobile</dt><dd>{profile?.phone ? formatPHMobile(profile.phone) : "—"}</dd>
        </dl>
        <div className="mt-8 rounded-2xl border border-edge bg-card p-6">
          <p className="font-medium">Your activity</p>
          <p className="mt-2 text-sm text-charcoal/80">Follow your pickup orders and quote requests, or find something new.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/unifai/orders" className="inline-flex h-11 items-center rounded-xl bg-olive px-5 text-sm font-medium text-white hover:bg-olive-dark">My orders</Link>
            <Link href="/" className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive">Browse UNIFAI</Link>
            {hasBusiness && <Link href="/business" className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive">Business workspace</Link>}
          </div>
        </div>
        <div className="mt-4 rounded-2xl border border-edge bg-card p-6">
          <p className="font-medium">Beauty bookings and inspiration boards</p>
          <p className="mt-2 text-sm text-charcoal/80">Beauty on UNIFAI is powered by HYGIEIA. Use this same account in the HYGIEIA app to book appointments and keep your boards.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/download" className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive">Get the app</Link>
            <Link href="/inspiration" className="inline-flex h-11 items-center rounded-xl border border-edge bg-card px-5 text-sm hover:border-olive">Browse inspiration</Link>
          </div>
        </div>
        <form action={logout} className="mt-8"><button className="text-sm underline underline-offset-4">Sign out</button></form>
      </div>
    </UnifaiShell>
  );
}
