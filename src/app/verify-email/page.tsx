import Link from "next/link";
import { AuthShell } from "@/components/ui/AuthShell";
import { AuthForm } from "@/components/ui/AuthForm";
import { resendVerification } from "@/app/auth/actions";

export const metadata = { title: { absolute: "Verify your email · UNIFAI" } };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email = "" } = await searchParams;
  return (
    <AuthShell title="Check your inbox"
      subtitle={`We sent a verification link${email ? ` to ${email}` : ""}. Open it to activate your account.`}
      footer={<Link className="text-ink underline" href="/login">Back to sign in</Link>}>
      <AuthForm action={resendVerification} submit="Resend verification email"
        fields={[{ name: "email", label: "Email", type: "email", defaultValue: email }]} />
    </AuthShell>
  );
}
