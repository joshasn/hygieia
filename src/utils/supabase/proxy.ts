import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** Routes that require a signed-in user. Business membership is checked server-side in the layout/RLS. */
// The public site is download-focused; account and business features live in the mobile app.
// Legacy web routes are parked in src/legacy-web (unrouted). Re-add prefixes here if they are ever re-mounted.
// DEMO EXEMPTION: /business/onboarding is public while it is a local-only prototype (no data leaves the browser).
// Remove the exemption below when wiring the real Supabase submit.
const PROTECTED_PREFIXES: string[] = ["/admin", "/business"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getUser() revalidates the token with Supabase Auth — never trust getSession() on the server.
  const { data: { user } } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  if (!user && pathname !== "/admin/login" && pathname !== "/business/login" && pathname !== "/business/onboarding" && PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.startsWith("/business") ? "/business/login" : "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}
