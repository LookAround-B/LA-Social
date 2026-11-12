import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no session cookie → straight to sign-in. The real
// check (session valid, user active, role on the brand) happens on the
// server for every page and action — see src/lib/access.ts.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("las_session")) {
    const url = new URL("/login", request.url);
    const next = request.nextUrl.pathname + request.nextUrl.search;
    if (next !== "/") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api/|_next/|favicon.ico|.*\\..*).*)"],
};
