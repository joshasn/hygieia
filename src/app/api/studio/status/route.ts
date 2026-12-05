import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import { getProvider } from "@/lib/studio/config";

export const dynamic = "force-dynamic";

/** Tells the app whether the server can really generate images (provider keys + service role configured). Reveals nothing else. */
export async function GET() {
  return NextResponse.json({ available: !!getProvider() && !!adminClient() });
}
