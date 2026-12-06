import { supabase } from "./supabase";
import { CATALOG } from "./preferences-core";
import { type MyStyle, cleanStyle, emptyStyle, styleFields } from "./mystyle-core";
export * from "./mystyle-core";

export const attributeFieldsFor = (slug: string) => styleFields(CATALOG[slug]?.fields ?? []);
const msg = (m: string) => m.replace(/^.*?:\s*/, "");

/** The signed-in customer's My Style, or null when none is saved. RLS lets only the owner read it. */
export async function fetchMyStyle(): Promise<MyStyle | null> {
  const { data, error } = await supabase.rpc("get_my_style");
  if (error) return null;
  const r = ((data ?? []) as (Partial<MyStyle> | null)[])[0];
  return r ? { ...emptyStyle(), ...r, attributes: r.attributes ?? {} } : null;
}
export async function saveMyStyle(s: MyStyle): Promise<{ ok: boolean; error?: string }> {
  const c = cleanStyle(s);
  const { error } = await supabase.rpc("save_my_style", { p_categories: c.categories, p_colors: c.colors, p_styles: c.styles, p_attributes: c.attributes, p_use: c.use_for_personalization });
  return error ? { ok: false, error: msg(error.message) } : { ok: true };
}
export async function clearMyStyle(): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("clear_my_style");
  return error ? { ok: false, error: msg(error.message) } : { ok: true };
}
