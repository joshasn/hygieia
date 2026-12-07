import { redirect } from "next/navigation";

/** UNIFAI lives at the site root; keep the old path working. */
export default function UnifaiRedirect() { redirect("/"); }
