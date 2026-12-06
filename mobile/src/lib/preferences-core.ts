/** Pure preference logic (no network, no storage) so it can be unit-tested. */
export type Field = { key: string; label: string; multi?: boolean; choices: string[] };
export type CategoryDef = { slug: string; name: string; styles: string[]; fields: Field[] };

const f = (key: string, label: string, choices: string[], multi = false): Field => ({ key, label, choices, multi });

export const CATALOG: Record<string, CategoryDef> = {
  nails: { slug: "nails", name: "Nails", styles: ["Minimal", "French", "Chrome", "Glam", "Nail art", "Natural", "Seasonal"], fields: [
    f("shape", "Shape", ["Almond", "Square", "Round", "Coffin", "Oval", "Stiletto"]), f("length", "Length", ["Short", "Medium", "Long"]),
    f("color", "Color family", ["Nude", "Neutral", "Pink", "Red", "Dark", "Bright", "Pastel"], true), f("finish", "Finish", ["Glossy", "Matte", "Chrome", "Glitter"], true),
    f("complexity", "Design detail", ["Simple", "Some detail", "Detailed art"])] },
  hair: { slug: "hair", name: "Hair", styles: ["Natural", "Classic", "Modern", "Bold color", "Protective", "Event styling"], fields: [
    f("length", "Desired length", ["Keep length", "Trim", "Shorter", "Much shorter"]), f("color", "Color", ["No color change", "Natural tones", "Lighter", "Darker", "Fashion color"]),
    f("technique", "Technique", ["Cut", "Color", "Highlights", "Balayage", "Treatment", "Rebond / straightening"], true), f("styling", "Styling", ["Blow-dry", "Curls", "Straight", "Updo", "None"])] },
  lashes: { slug: "lashes", name: "Lashes", styles: ["Natural", "Wispy", "Dramatic", "Doll eye", "Cat eye"], fields: [
    f("curl", "Curl", ["J", "B", "C", "D", "No preference"]), f("length", "Length", ["Short", "Medium", "Long", "No preference"]),
    f("volume", "Volume", ["Classic", "Hybrid", "Volume", "Mega volume"]), f("mapping", "Mapping", ["Natural", "Cat eye", "Doll eye", "Open eye", "Let my professional decide"])] },
  tattoos: { slug: "tattoos", name: "Tattoos", styles: ["Fine line", "Minimal", "Traditional", "Blackwork", "Realism", "Lettering"], fields: [
    f("placement", "Placement", ["Arm", "Forearm", "Leg", "Back", "Chest", "Ribs", "Neck", "Other"]), f("size", "Size", ["Small", "Medium", "Large", "Not sure"]),
    f("color", "Color", ["Black and grey", "Color", "Not sure"]), f("tattoo_style", "Style direction", ["Fine line", "Bold line", "Shaded", "Not sure"])] },
  barbers: { slug: "barbers", name: "Barbers", styles: ["Classic", "Fade", "Crop", "Long", "Beard focus"], fields: [
    f("cut", "Cut", ["Trim", "Short", "Fade", "Taper", "Long layers"]), f("beard", "Beard", ["None", "Trim", "Shape", "Clean shave"]), f("finish", "Finish", ["Natural", "Textured", "Slick", "Product-free"])] },
  esthetics: { slug: "esthetics", name: "Esthetics", styles: ["Glow", "Calming", "Acne care", "Anti-aging", "Relaxing"], fields: [
    f("skin", "Skin type", ["Dry", "Oily", "Combination", "Sensitive", "Not sure"]), f("concern", "Main concern", ["Hydration", "Breakouts", "Dullness", "Fine lines", "Pigmentation", "Redness"], true),
    f("sensitivity", "Sensitivities", ["Fragrance", "Retinoids", "Acids", "None known"], true)] },
  massage: { slug: "massage", name: "Massage", styles: ["Relaxing", "Deep tissue", "Sports", "Prenatal", "Targeted relief"], fields: [
    f("pressure", "Pressure", ["Light", "Medium", "Firm"]), f("focus", "Focus areas", ["Neck and shoulders", "Back", "Legs", "Feet", "Full body"], true), f("avoid", "Areas to avoid", ["None", "Lower back", "Neck", "Feet", "Other"], true)] },
  "pet-grooming": { slug: "pet-grooming", name: "Pet grooming", styles: ["Full groom", "Bath and tidy", "Breed standard", "Short and easy", "Teddy"], fields: [
    f("pet", "Pet", ["Dog", "Cat", "Other"]), f("size", "Size", ["Small", "Medium", "Large"]), f("coat", "Coat", ["Short", "Medium", "Long", "Curly", "Matted"]), f("temperament", "Temperament", ["Calm", "Nervous", "Energetic", "Needs gentle handling"])] },
  "auto-detailing": { slug: "auto-detailing", name: "Auto detailing", styles: ["Exterior refresh", "Interior deep clean", "Full detail", "Paint care", "Maintenance"], fields: [
    f("vehicle", "Vehicle", ["Sedan", "SUV", "Pickup", "Van", "Motorcycle"]), f("focus", "Focus", ["Exterior", "Interior", "Wheels", "Paint", "Odor"], true), f("condition", "Condition", ["Light dirt", "Moderate", "Heavy", "Not sure"])] },
  other: { slug: "other", name: "Other", styles: [], fields: [] },
};
export const defFor = (slug: string | null | undefined): CategoryDef => CATALOG[slug ?? ""] ?? CATALOG.other;

export const EXPECTATIONS = [
  { value: "close_to_reference", label: "Close to my reference" },
  { value: "open_to_recommendations", label: "Open to recommendations" },
  { value: "decide_on_arrival", label: "Help me decide on arrival" },
] as const;
export type Expectation = typeof EXPECTATIONS[number]["value"];
export const EXPECTATION_LABEL: Record<string, string> = Object.fromEntries(EXPECTATIONS.map((e) => [e.value, e.label]));
export const NOTES_MAX = 1000;
export const MAX_IMAGES = 5;

export type Draft = { styles: string[]; options: Record<string, string | string[]>; expectation: Expectation | null; notes: string; refIds: string[]; postIds: string[]; designIds: string[] };
export const emptyDraft = (): Draft => ({ styles: [], options: {}, expectation: null, notes: "", refIds: [], postIds: [], designIds: [] });
export const draftHasContent = (d: Draft) => d.styles.length > 0 || Object.keys(d.options).length > 0 || !!d.expectation || d.notes.trim().length > 0 || d.refIds.length + d.postIds.length + d.designIds.length > 0;
export const imageCount = (d: Draft) => d.refIds.length + d.postIds.length + d.designIds.length;

/** Remove empty values so the saved object stays small and readable. */
export function cleanOptions(o: Draft["options"]): Draft["options"] {
  const out: Draft["options"] = {};
  for (const [k, v] of Object.entries(o)) { if (Array.isArray(v) ? v.length : v) out[k] = v; }
  return out;
}

export type BizOption = { field_key: string; enabled: boolean; choices: string[] };

/** Apply the business's choices to the generic menu. */
export function fieldsFor(def: CategoryDef, biz: BizOption[]): Field[] {
  const m = new Map(biz.map((o) => [o.field_key, o]));
  return def.fields.filter((x) => m.get(x.key)?.enabled !== false).map((x) => { const ch = m.get(x.key)?.choices ?? []; return ch.length ? { ...x, choices: ch } : x; });
}
