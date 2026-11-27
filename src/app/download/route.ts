import { NextResponse, type NextRequest } from "next/server";
import { STORE_LINKS } from "@/config/app-links";

/** Smart download link (QR target): iOS → App Store, Android → Google Play, otherwise the download section. */
export function GET(request: NextRequest) {
  const ua = request.headers.get("user-agent") ?? "";
  const ios = /iPhone|iPad|iPod/i.test(ua);
  const android = /Android/i.test(ua);
  const target = ios ? STORE_LINKS.ios : android ? STORE_LINKS.android : null;
  const res = target?.status === "live" ? NextResponse.redirect(target.url) : NextResponse.redirect(new URL("/#download", request.url));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
