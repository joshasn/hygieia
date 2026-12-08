import Link from "next/link";
import { AuthShell } from "@/components/ui/AuthShell";
import { AuthForm } from "@/components/ui/AuthForm";
import { register } from "@/app/auth/actions";

export const metadata = { title: { absolute: "Create account · UNIFAI" } };

export default function RegisterPage() {
  return (
    <AuthShell title="Create your account" subtitle="One UNIFAI account for ordering, booking and running your business."
      footer={<>Already registered? <Link className="text-ink underline" href="/login">Sign in</Link></>}>
      <AuthForm action={register} submit="Create account"
        fields={[
          { name: "full_name", label: "Full name", autoComplete: "name" },
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "phone", label: "Mobile (optional)", placeholder: "0917 123 4567", hint: "Philippine mobile number", autoComplete: "tel", required: false },
          { name: "password", label: "Password", type: "password", hint: "At least 8 characters", autoComplete: "new-password" },
          { name: "confirm", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]} />
    </AuthShell>
  );
}
