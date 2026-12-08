import Link from "next/link";
import { AuthShell } from "@/components/ui/AuthShell";
import { AuthForm } from "@/components/ui/AuthForm";
import { FormMessage } from "@/components/ui/Form";
import { login } from "@/app/auth/actions";

export const metadata = { title: { absolute: "Sign in · UNIFAI" } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "/account", error } = await searchParams;
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to order, book and manage your plans, or open your business workspace."
      footer={<>New to UNIFAI? <Link className="text-ink underline" href="/register">Create an account</Link></>}>
      {error && <div className="mb-5"><FormMessage kind="error">That link is invalid or has expired. Please try again.</FormMessage></div>}
      <AuthForm action={login} submit="Sign in" hidden={{ next }}
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]} />
      <p className="mt-4 text-sm"><Link className="text-stone underline" href="/forgot-password">Forgot password?</Link></p>
    </AuthShell>
  );
}
