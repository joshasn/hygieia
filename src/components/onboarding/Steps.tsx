"use client";
import { Plus, Shapes, ShoppingBag, Sparkles, Trash2, Utensils, Wrench } from "lucide-react";
import { CATEGORIES, TIME_ZONES, WEEKDAYS, blankItem, defaultAvailability, getCategory, type CategoryConfig } from "@/lib/onboarding/registry";
import type { CategoryId, Errors, OfferItem, OnboardingDraft } from "@/lib/onboarding/types";
import { sampleDraft } from "@/lib/onboarding/samples";
import { ImageUpload } from "./ImageUpload";
import { Card, Field, Select, TextArea, TextInput, Toggle } from "./ui";

export type StepProps = { draft: OnboardingDraft; update: (fn: (d: OnboardingDraft) => OnboardingDraft) => void; errors: Errors };

export function CategoryIcon({ icon, size = 22 }: { icon: CategoryConfig["icon"]; size?: number }) {
  const I = { sparkles: Sparkles, utensils: Utensils, "shopping-bag": ShoppingBag, wrench: Wrench }[icon] ?? Shapes;
  return <I size={size} aria-hidden strokeWidth={1.6} />;
}

/* ───────── Step 1 ───────── */
export function StepCategory({ draft, update, errors }: StepProps) {
  const cat = getCategory(draft.category);
  const pick = (id: CategoryId) => update((d) => d.category === id ? d : { ...d, category: id, businessType: "", items: [], availability: defaultAvailability(getCategory(id)) });
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="sr-only">Business category</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {CATEGORIES.map((c) => {
            const on = draft.category === c.id;
            return (
              <label key={c.id} className={`relative flex cursor-pointer gap-4 rounded-2xl border bg-card p-5 transition-all focus-within:ring-2 focus-within:ring-olive/40 hover:border-olive/60 ${on ? "border-olive ring-1 ring-olive" : "border-edge"}`}>
                <input type="radio" name="category" value={c.id} checked={on} onChange={() => pick(c.id)} className="sr-only" />
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${on ? "bg-olive text-white" : "bg-olive-soft text-olive-dark"}`}><CategoryIcon icon={c.icon} /></span>
                <span>
                  <span className="block font-medium text-charcoal">{c.name}</span>
                  <span className="mt-0.5 block text-sm text-charcoal/80">{c.tagline}</span>
                  <span className="mt-1.5 block text-xs text-muted">{c.examples}</span>
                </span>
              </label>
            );
          })}
        </div>
        {errors.category && <p role="alert" className="mt-2 text-xs text-danger">{errors.category}</p>}
      </fieldset>
      <p className="text-sm text-muted">
        Just exploring?{" "}
        <button type="button" onClick={() => update((d) => sampleDraft(d, d.category))} className="font-medium text-olive-dark underline underline-offset-4 hover:text-charcoal">
          Load a sample {cat ? cat.name.toLowerCase() : ""} business
        </button>{" "}
        to see the whole flow. This replaces what you&apos;ve entered.
      </p>
      {cat && (
        <Card>
          <Field label="Specific business type" error={errors.businessType}>
            {(p) => (
              <Select {...p} value={draft.businessType} onChange={(e) => update((d) => ({ ...d, businessType: e.target.value }))}>
                <option value="">Select a type…</option>
                {cat.businessTypes.map((t) => <option key={t}>{t}</option>)}
              </Select>
            )}
          </Field>
          <p className="mt-4 text-xs text-muted">With {cat.name}, your account will include: {cat.tools.join(", ")}.</p>
        </Card>
      )}
    </div>
  );
}

/* ───────── Step 2 ───────── */
export function StepBusiness({ draft, update, errors }: StepProps) {
  const set = <K extends keyof OnboardingDraft["info"]>(k: K, v: OnboardingDraft["info"][K]) => update((d) => ({ ...d, info: { ...d.info, [k]: v } }));
  const i = draft.info;
  return (
    <Card className="space-y-5">
      <Field label="Business name" error={errors.name}>{(p) => <TextInput {...p} value={i.name} onChange={(e) => set("name", e.target.value)} autoComplete="organization" placeholder="e.g. Lumière Nail Studio" />}</Field>
      <Field label="Address" error={errors.address} hint="Street, barangay and city.">{(p) => <TextInput {...p} value={i.address} onChange={(e) => set("address", e.target.value)} autoComplete="street-address" />}</Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Phone" error={errors.phone}>{(p) => <TextInput {...p} type="tel" value={i.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" placeholder="+63 9XX XXX XXXX" />}</Field>
        <Field label="Email" error={errors.email}>{(p) => <TextInput {...p} type="email" value={i.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />}</Field>
      </div>
      <Field label="Short description" error={errors.description} hint={`${i.description.length}/400 characters`}>
        {(p) => <TextArea {...p} value={i.description} maxLength={400} onChange={(e) => set("description", e.target.value)} placeholder="What makes your business special?" />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-[8rem_1fr]">
        <ImageUpload label="Logo" shape="square" maxEdge={400} value={i.logo} onChange={(v) => set("logo", v)} />
        <ImageUpload label="Cover photo" shape="wide" maxEdge={1400} value={i.cover} onChange={(v) => set("cover", v)} hint="Wide photos work best. PNG, JPG or WebP, up to 8 MB." />
      </div>
    </Card>
  );
}

/* ───────── Step 3 ───────── */
export function StepOffer({ draft, update, errors }: StepProps) {
  const cat = getCategory(draft.category);
  if (!cat) return null;
  const f = cat.offer.fields, o = cat.offer;
  const setItem = (id: string, patch: Partial<OfferItem>) => update((d) => ({ ...d, items: d.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const items = draft.items.length ? draft.items : null;
  return (
    <div className="space-y-4">
      {errors.items && <p role="alert" className="text-sm text-danger">{errors.items}</p>}
      {(items ?? []).map((it, n) => {
        const e = (k: string) => errors[`item.${n}.${k}`];
        const quote = f.includes("priceMode") && it.priceMode === "quote";
        return (
          <Card key={it.id} className="space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-charcoal">{o.singular[0].toUpperCase() + o.singular.slice(1)} {n + 1}</h3>
              <button type="button" onClick={() => update((d) => ({ ...d, items: d.items.filter((x) => x.id !== it.id) }))} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted hover:text-danger" aria-label={`Remove ${o.singular} ${n + 1}`}><Trash2 size={14} aria-hidden />Remove</button>
            </div>
            <Field label={o.nameLabel} error={e("name")}>{(p) => <TextInput {...p} value={it.name} onChange={(ev) => setItem(it.id, { name: ev.target.value })} placeholder={o.namePlaceholder} />}</Field>
            <div className="grid gap-5 sm:grid-cols-2">
              {f.includes("price") && (
                <div className="space-y-3">
                  {f.includes("priceMode") && (
                    <Toggle checked={quote} onChange={(v) => setItem(it.id, { priceMode: v ? "quote" : "fixed", price: v ? "" : it.price })} label="Quotation required" description="Customers request a quote instead of seeing a price." />
                  )}
                  {!quote && <Field label={f.includes("priceMode") ? "Starting price (₱)" : "Price (₱)"} error={e("price")}>{(p) => <TextInput {...p} inputMode="decimal" value={it.price} onChange={(ev) => setItem(it.id, { price: ev.target.value.replace(/[^0-9.]/g, "") })} placeholder="0.00" />}</Field>}
                </div>
              )}
              {f.includes("duration") && <Field label={cat.id === "services" ? "Estimated duration (minutes)" : "Duration (minutes)"} error={e("duration")}>{(p) => <TextInput {...p} inputMode="numeric" value={it.duration} onChange={(ev) => setItem(it.id, { duration: ev.target.value.replace(/\D/g, "") })} placeholder="60" />}</Field>}
              {f.includes("prepTime") && <Field label="Preparation time (minutes)" error={e("prepTime")}>{(p) => <TextInput {...p} inputMode="numeric" value={it.prepTime} onChange={(ev) => setItem(it.id, { prepTime: ev.target.value.replace(/\D/g, "") })} placeholder="10" />}</Field>}
              {f.includes("quantity") && <Field label="Available quantity" error={e("quantity")}>{(p) => <TextInput {...p} inputMode="numeric" value={it.quantity} onChange={(ev) => setItem(it.id, { quantity: ev.target.value.replace(/\D/g, "") })} placeholder="0" />}</Field>}
            </div>
            {f.includes("description") && <Field label="Description" optional>{(p) => <TextArea {...p} value={it.description} maxLength={300} onChange={(ev) => setItem(it.id, { description: ev.target.value })} className="min-h-20" />}</Field>}
            {f.includes("employees") && <Field label="Assigned employees" optional hint="Names separated by commas. You can manage your full team after approval.">{(p) => <TextInput {...p} value={it.employees} onChange={(ev) => setItem(it.id, { employees: ev.target.value })} placeholder="e.g. Ana, Mika" />}</Field>}
            {f.includes("photo") && <ImageUpload label={o.photoLabel} shape="thumb" maxEdge={800} value={it.photo} onChange={(v) => setItem(it.id, { photo: v })} />}
            {f.includes("available") && <Toggle checked={it.available} onChange={(v) => setItem(it.id, { available: v })} label={o.availableLabel ?? "Available"} />}
          </Card>
        );
      })}
      {!items && <Card className="text-center text-sm text-muted">No {o.plural} yet. Add your first one to continue.</Card>}
      <button type="button" onClick={() => update((d) => ({ ...d, items: [...d.items, blankItem()] }))}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-olive/60 text-sm font-medium text-olive-dark hover:bg-olive-soft">
        <Plus size={16} aria-hidden />Add another item
      </button>
    </div>
  );
}

/* ───────── Step 4 ───────── */
export function StepAvailability({ draft, update, errors }: StepProps) {
  const cat = getCategory(draft.category);
  if (!cat) return null;
  const a = draft.availability;
  const setA = (patch: Partial<typeof a>) => update((d) => ({ ...d, availability: { ...d.availability, ...patch } }));
  return (
    <div className="space-y-4">
      <Card className="space-y-5">
        <h3 className="text-sm font-medium text-charcoal">How customers use your business</h3>
        {cat.modes.appointments && <Toggle checked={a.acceptsAppointments} onChange={(v) => setA({ acceptsAppointments: v })} label={cat.id === "services" ? "Accept appointments & quote requests" : "Accept online bookings"} />}
        {cat.modes.orders && <Toggle checked={a.acceptsOrders} onChange={(v) => setA({ acceptsOrders: v })} label="Accept online orders" />}
        {cat.modes.pickup && <Toggle checked={a.pickupAvailable} onChange={(v) => setA({ pickupAvailable: v })} label="Pickup available" description="Customers collect orders from your location." />}
        {errors.modes && <p role="alert" className="text-xs text-danger">{errors.modes}</p>}
        <div className="grid gap-5 sm:grid-cols-2">
          {a.acceptsOrders && <Field label="Default preparation time (minutes)" error={errors.prepMinutes}>{(p) => <TextInput {...p} inputMode="numeric" value={a.prepMinutes} onChange={(e) => setA({ prepMinutes: e.target.value.replace(/\D/g, "") })} />}</Field>}
          {a.acceptsAppointments && <Field label="Minimum booking notice (hours)" error={errors.bookingLeadHours}>{(p) => <TextInput {...p} inputMode="numeric" value={a.bookingLeadHours} onChange={(e) => setA({ bookingLeadHours: e.target.value.replace(/\D/g, "") })} />}</Field>}
        </div>
      </Card>
      <Card className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-sm font-medium text-charcoal">Weekly operating hours</h3>
          <div className="w-full sm:w-56"><Field label="Time zone">{(p) => <Select {...p} value={a.timeZone} onChange={(e) => setA({ timeZone: e.target.value })}>{TIME_ZONES.map((z) => <option key={z}>{z}</option>)}</Select>}</Field></div>
        </div>
        {errors.hours && <p role="alert" className="text-xs text-danger">{errors.hours}</p>}
        <ul className="divide-y divide-edge">
          {a.hours.map((h) => {
            const set = (patch: Partial<typeof h>) => setA({ hours: a.hours.map((x) => (x.day === h.day ? { ...x, ...patch } : x)) });
            const err = errors[`hours.${h.day}`];
            return (
              <li key={h.day} className="py-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="w-36"><Toggle checked={h.open} onChange={(v) => set({ open: v })} label={WEEKDAYS[h.day]} /></div>
                  {h.open ? (
                    <div className="flex items-center gap-2">
                      <TextInput type="time" aria-label={`${WEEKDAYS[h.day]} opens`} value={h.opens} onChange={(e) => set({ opens: e.target.value })} className="w-32" aria-invalid={!!err} />
                      <span className="text-muted" aria-hidden>–</span>
                      <TextInput type="time" aria-label={`${WEEKDAYS[h.day]} closes`} value={h.closes} onChange={(e) => set({ closes: e.target.value })} className="w-32" aria-invalid={!!err} />
                    </div>
                  ) : <span className="text-sm text-muted">Closed</span>}
                </div>
                {err && <p role="alert" className="mt-1.5 text-xs text-danger">{err}</p>}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
