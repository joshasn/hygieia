"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { UUID } from "@/lib/inspiration-public";
import { createClient } from "@/utils/supabase/server";

/** Saves a look to the visitor's default "Saved" board with the same database function the app uses. Signed-out visitors are sent to sign in first. */
export async function savePostAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  const { error } = await (await createClient()).rpc("save_post_to_board", { p_post: id });
  if (error?.message.startsWith("Sign in")) redirect("/login?next=%2F");
  revalidatePath("/hygieia");
}
