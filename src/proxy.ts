import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, LOCALES } from "@/contracts/santa";
import { pickLocale } from "@/i18n/negotiate";

/**
 * Sends any path without a locale prefix (including `/`) to the same path under the visitor's
 * locale with a real 307: cookie, then Accept-Language, then `ru`. Unknown paths then land on the
 * translated not-found page of `[locale]`.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";
  if ((LOCALES as readonly string[]).includes(first)) return NextResponse.next();

  const locale = pickLocale({
    cookie: request.cookies.get(LOCALE_COOKIE)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  url.search = search;
  return NextResponse.redirect(url, 307);
}

export const config = {
  // Skip the API, Next internals and anything that looks like a file (favicon.ico, robots.txt…).
  matcher: ["/((?!api/|_next/|.*\\.[^/]+$).*)"],
};
