import { redirect } from "next/navigation";
import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { SiteFooter } from "@/legacy-web/components/workspace/SiteFooter";
import { ButtonLink } from "@/components/ui/Button";
import { getCurrentUser, getMemberships } from "@/lib/workspace";
import { formatPHMobile } from "@/config/locale";
import { createClient } from "@/utils/supabase/server";
import Link from "next/link";

export const metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account");
  const supabase = await createClient();
  const { data: profile } = await supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle();
  const memberships = await getMemberships(user.id);

  return (
    <>
      <SiteHeader />
      <main className="container-x py-14 max-w-4xl">
        <p className="eyebrow mb-3">Personal</p>
        <h1 className="display text-4xl md:text-5xl">{profile?.full_name || "Your account"}</h1>
        <dl className="mt-6 text-sm grid grid-cols-[8rem_1fr] gap-y-2">
          <dt className="text-stone">Email</dt><dd>{user.email}</dd>
          <dt className="text-stone">Mobile</dt><dd>{profile?.phone ? formatPHMobile(profile.phone) : "—"}</dd>
        </dl>

        <section className="mt-14">
          <h2 className="display text-2xl mb-4">Bookings</h2>
          <p className="text-stone text-sm border border-dashed border-line p-6">No bookings yet. Booking opens in Phase 2.</p>
        </section>
        <section className="mt-10">
          <h2 className="display text-2xl mb-4">Favorites</h2>
          <p className="text-stone text-sm border border-dashed border-line p-6">Saved businesses will appear here.</p>
        </section>

        <section className="mt-14">
          <h2 className="display text-2xl mb-4">Business workspaces</h2>
          {memberships.length > 0 && (
            <ul className="divide-y divide-line border-y border-line mb-6">
              {memberships.map((m) => (
                <li key={m.business.id}><Link href={`/business/${m.business.slug}`} className="flex justify-between py-4 hover:bg-sand/50 px-2"><span>{m.business.name}</span><span className="text-stone capitalize text-sm">{m.role}</span></Link></li>
              ))}
            </ul>
          )}
          <ButtonLink href="/business/new" variant="secondary">Create business workspace</ButtonLink>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
