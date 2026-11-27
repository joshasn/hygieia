import { SiteHeader } from "@/legacy-web/components/workspace/SiteHeader";
import { AuthForm } from "@/components/ui/AuthForm";
import { createWorkspace } from "@/app/auth/actions";

export const metadata = { title: "Create business workspace" };

export default function NewBusinessPage() {
  return (
    <>
      <SiteHeader />
      <main className="container-x py-14 max-w-md">
        <p className="eyebrow mb-3">Business</p>
        <h1 className="display text-4xl mb-2">Create your workspace</h1>
        <p className="text-stone mb-8">You&apos;ll be the owner. You start on the Free plan and can change plans later.</p>
        <AuthForm action={createWorkspace} submit="Create workspace"
          fields={[
            { name: "name", label: "Business name", placeholder: "e.g. Kuko Studio" },
            { name: "slug", label: "Web address", placeholder: "kuko-studio", hint: "hygieia/b/your-address — lowercase letters, numbers, hyphens" },
          ]} />
      </main>
    </>
  );
}
