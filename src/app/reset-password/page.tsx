import { AuthShell } from "@/components/ui/AuthShell";
import { AuthForm } from "@/components/ui/AuthForm";
import { resetPassword } from "@/app/auth/actions";

export const metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <AuthShell title="Choose a new password">
      <AuthForm action={resetPassword} submit="Update password"
        fields={[
          { name: "password", label: "New password", type: "password", hint: "At least 8 characters", autoComplete: "new-password" },
          { name: "confirm", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]} />
    </AuthShell>
  );
}
