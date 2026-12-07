import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES } from "@/lib/onboarding/registry";
import { CategoryIcon } from "@/components/onboarding/Steps";
import { UnifaiShell } from "@/components/unifai/Shell";
import { BusinessCard } from "@/components/unifai/BusinessCard";
import { listings } from "@/lib/unifai/discovery";

export const metadata: Metadata = { title: "UNIFAI — discover local businesses", description: "Beauty, food, shopping and services from local businesses in one place." };
export const revalidate = 60;

export default async function UnifaiHome() {
  const { items, error } = await listings();
  const count = (id: string) => items.filter((b) => b.vertical === id).length;
  return (
    <UnifaiShell>
      <h1 className="font-serif text-4xl text-charcoal sm:text-5xl">Everything local, in one place.</h1>
      <p className="mt-3 max-w-xl text-charcoal/80">Book beauty appointments, order from cafés, shop local and hire trusted services.</p>
      <ul className="mt-8 grid gap-3 sm:grid-cols-2">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <Link href={`/unifai/${c.id}`} className="flex gap-4 rounded-2xl border border-edge bg-card p-5 transition-colors hover:border-olive/60">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-olive-soft text-olive-dark"><CategoryIcon icon={c.icon} /></span>
              <span><span className="block font-medium">{c.name}</span><span className="block text-sm text-charcoal/80">{c.tagline}</span><span className="mt-1 block text-xs text-muted">{count(c.id)} {count(c.id) === 1 ? "business" : "businesses"}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="mt-12 font-serif text-2xl">Featured</h2>
      {error ? <p role="alert" className="mt-3 text-sm text-danger">We couldn&apos;t load businesses right now. Please try again.</p>
        : items.length === 0 ? <p className="mt-3 text-sm text-muted">No businesses yet.</p>
        : <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((b) => <BusinessCard key={b.id} b={b} />)}</div>}
    </UnifaiShell>
  );
}
