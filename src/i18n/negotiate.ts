import { DEFAULT_LOCALE, isLocale, LOCALES, type Locale } from "@/contracts/santa";

/** Parses an `Accept-Language` header into language tags, most preferred first. */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam ? Number(qParam.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((entry) => entry.tag && entry.tag !== "*" && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map((entry) => entry.tag);
}

/** Matches `ro-MD`, `ru`, `en-GB`… to a supported locale by primary subtag. */
export function matchLocale(tag: string): Locale | null {
  const primary = tag.toLowerCase().split("-")[0];
  // `mo` is the legacy tag for Romanian as written in Moldova.
  const normalized = primary === "mo" ? "ro" : primary;
  return isLocale(normalized) ? normalized : null;
}

/** Cookie first, then `Accept-Language`, then the default (`ru`). */
export function pickLocale({
  cookie,
  acceptLanguage,
}: {
  cookie?: string | null;
  acceptLanguage?: string | null;
}): Locale {
  if (isLocale(cookie)) return cookie;
  for (const tag of parseAcceptLanguage(acceptLanguage)) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

/** Swaps the leading locale segment of `pathname` (or prefixes one if missing). */
export function switchLocaleInPath(pathname: string, locale: Locale): string {
  const segments = pathname.split("/");
  // segments[0] is "" because pathname starts with "/".
  if (segments.length > 1 && (LOCALES as readonly string[]).includes(segments[1])) {
    segments[1] = locale;
    return segments.join("/") || `/${locale}`;
  }
  return `/${locale}${pathname === "/" ? "" : pathname}`;
}
