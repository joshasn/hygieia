import type { Metadata } from "next";
import { adminLogin } from "@/app/admin/actions";
import { Wordmark } from "@/components/ui/Wordmark";

export const metadata: Metadata = { title: { absolute: "Admin sign in · UNIFAI" }, robots: { index: false, follow: false } };

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ error?: string; denied?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="min-h-screen grid place-items-center px-6">
      <form action={adminLogin} className="w-full max-w-sm space-y-5">
        <Wordmark brand="unifai" />
        <p className="eyebrow">Administrator access</p>
        {sp.error && <p role="alert" className="border border-danger/40 px-4 py-3 text-sm text-danger">Incorrect email or password.</p>}
        {sp.denied && <p role="alert" className="border border-danger/40 px-4 py-3 text-sm text-danger">This account is not authorized to use the admin console.</p>}
        <label className="block"><span className="eyebrow mb-2 block">Email</span><input name="email" type="email" required autoComplete="email" className="h-12 w-full border border-line bg-paper px-4 outline-none focus:border-ink" /></label>
        <label className="block"><span className="eyebrow mb-2 block">Password</span><input name="password" type="password" required autoComplete="current-password" className="h-12 w-full border border-line bg-paper px-4 outline-none focus:border-ink" /></label>
        <button className="h-12 w-full bg-ink text-ivory hover:bg-clay-dark">Sign in</button>
      </form>
    </main>
  );
}
