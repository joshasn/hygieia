import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { adminClient } from "@/lib/supabase-admin";
import { getProvider } from "@/lib/studio/config";
import { StudioError, runGeneration, studioError, validateRequest, type Admin } from "@/lib/studio/engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST create_my_look request with `Authorization: Bearer <user access token>`.
 * The user id comes from the verified token, never from the body. Quota, consent and idempotency are enforced in the database (studio_begin_generation).
 */
export async function POST(req: NextRequest) {
  const fail = (e: StudioError) => NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "unauthorized", message: "Sign in to use AI Studio." }, { status: 401 });

  const provider = getProvider(), admin = adminClient();
  if (!provider || !admin) return fail(studioError("studio_not_configured"));      // checked BEFORE anything is recorded: no row, no quota used

  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data: u } = await anon.auth.getUser(token);
  if (!u.user) return NextResponse.json({ error: "unauthorized", message: "Sign in to use AI Studio." }, { status: 401 });

  try {
    const body = await req.json().catch(() => null);
    const request = validateRequest(body);
    const result = await runGeneration({ admin: admin as unknown as Admin, provider, userId: u.user.id }, request);
    return NextResponse.json({ generation_id: result.generationId, session_id: result.sessionId, status: result.status, reused: result.reused });
  } catch (e) {
    if (e instanceof StudioError) return fail(e);
    console.error("studio generate failed", (e as Error)?.message);               // message only: never log request bodies, tokens or keys
    return fail(studioError("provider_error"));
  }
}
