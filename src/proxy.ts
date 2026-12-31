import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every page: request id, CSP with a per-request nonce, and host
 * separation (super-admin pages only on the admin host). Real security checks
 * (tenant, membership, permission, module) happen again on the server for
 * every page, action and API call.
 */
function rootHostname(): string {
  try {
    return new URL(process.env.APP_URL ?? "http://localhost:3000").hostname.toLowerCase();
  } catch {
    return "localhost";
  }
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const requestId = crypto.randomUUID();
  const isDev = process.env.NODE_ENV !== "production";
  // Asking the browser to upgrade every request to https only makes sense when the site is served
  // over https; on a plain-http address (a test server by IP) it would block every script and style.
  const httpsSite = (process.env.APP_URL ?? "").startsWith("https://");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    // Only the patient app service worker; 'strict-dynamic' would otherwise block it.
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(!isDev && httpsSite ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const hostname = (request.headers.get("host") ?? "").split(":")[0]?.toLowerCase() ?? "";
  const root = rootHostname();
  const isAdminHost = hostname === `admin.${root}`;
  const path = request.nextUrl.pathname;
  const singleTenant = process.env.SINGLE_TENANT === "true";

  if (path.startsWith("/admin") && !isAdminHost && !singleTenant) {
    return new NextResponse("Not found", { status: 404 });
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg|brand/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
