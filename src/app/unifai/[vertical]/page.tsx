import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCategory } from "@/lib/onboarding/registry";
import type { CategoryId } from "@/lib/onboarding/types";
import { UnifaiShell } from "@/components/unifai/Shell";
import { BusinessCard } from "@/components/unifai/BusinessCard";
import { listings } from "@/lib/unifai/discovery";

export const revalidate = 60;
type Props = { params: Promise<{ vertical: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = getCategory((await params).vertical as CategoryId);
  return { title: c ? `${c.name} · UNIFAI` : "UNIFAI" };
}

export default async function VerticalPage({ params }: Props) {
  const cat = getCategory((await params).vertical as CategoryId);
  if (!cat) notFound();
  const { items, error } = await listings(cat.id);
  return (
    <UnifaiShell>
      <h1 className="font-serif text-4xl text-charcoal">{cat.name}</h1>
      <p className="mt-2 text-charcoal/80">{cat.examples}</p>
      {error ? <p role="alert" className="mt-8 text-sm text-danger">We couldn&apos;t load businesses right now. Please try again.</p>
        : items.length === 0 ? <p className="mt-8 text-sm text-muted">No {cat.name.toLowerCase()} businesses are listed yet.</p>
        : <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((b) => <BusinessCard key={b.id} b={b} />)}</div>}
    </UnifaiShell>
  );
}
