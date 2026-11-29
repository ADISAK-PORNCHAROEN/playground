import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import type { NextAuthRequest } from "next-auth";
import { auth, configuredOwner, ownerEnforcementEnabled } from "@/server/auth";

const keycloakProxy = auth((request: NextAuthRequest, _event: NextFetchEvent) => {
  void _event;
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();
  if (configuredOwner(request.auth?.user?.id)) return NextResponse.next();
  const signIn = new URL("/api/auth/signin", request.url);
  signIn.searchParams.set("callbackUrl", request.nextUrl.href);
  return NextResponse.redirect(signIn);
});

export function proxy(request: NextRequest, event: NextFetchEvent) {
  if (ownerEnforcementEnabled()) {
    const configured = process.env.AUTH_URL;
    if (configured && request.nextUrl.hostname === "127.0.0.1") {
      const canonical = new URL(configured);
      if (canonical.hostname === "localhost" && canonical.port === request.nextUrl.port) {
        const target = request.nextUrl.clone();
        target.hostname = "localhost";
        return NextResponse.redirect(target);
      }
    }
    return keycloakProxy(request, event);
  }
  const password = process.env.DEMO_PASSWORD;
  const authorization = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Basic ${Buffer.from(`demo:${password}`).toString("base64")}`);
  const actual = Buffer.from(authorization);
  if (password && actual.length === expected.length && timingSafeEqual(actual, expected)) {
    return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="AI Playground", charset="UTF-8"', "Cache-Control": "no-store" },
  });
}
export const config = { matcher: ["/workbench/:path*", "/api/demo/:path*"] };
