import Link from "next/link";
import { AuthShell } from "@/components/ui/AuthShell";
import { AuthForm } from "@/components/ui/AuthForm";
import { forgotPassword } from "@/app/auth/actions";

export const metadata = { title: { absolute: "Forgot password · UNIFAI" } };

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to choose a new one."
      footer={<Link className="text-ink underline" href="/login">Back to sign in</Link>}>
      <AuthForm action={forgotPassword} submit="Send reset link"
        fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]} />
    </AuthShell>
  );
}
