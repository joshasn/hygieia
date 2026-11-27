import Link from "next/link";
import { Wordmark } from "@/components/ui/Wordmark";
import { ImageSlot } from "@/components/ui/ImageSlot";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="min-h-screen grid md:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-12 md:px-16">
        <div className="max-w-sm w-full mx-auto">
          <Link href="/" className="inline-block mb-12"><Wordmark /></Link>
          <h1 className="display text-4xl mb-2">{title}</h1>
          {subtitle && <p className="text-stone mb-8">{subtitle}</p>}
          {children}
          {footer && <div className="mt-8 text-sm text-stone">{footer}</div>}
        </div>
      </div>
      <div className="hidden md:block"><ImageSlot alt="Editorial beauty photography" ratio="h-full min-h-screen" seed={1} label="Photography goes here" /></div>
    </main>
  );
}
