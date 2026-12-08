import { invitePath, LOCALE_COOKIE, type Locale } from "@/contracts/santa";

/** Fragment id of the join-link card on the manage screen. */
export const SHARE_ANCHOR = "join-link";

/** App paths for a locale. Keep every in-app href going through here. */
export const paths = {
  home: (l: Locale) => `/${l}`,
  signIn: (l: Locale, next?: string) => `/${l}/signin${next ? `?next=${encodeURIComponent(next)}` : ""}`,
  signUp: (l: Locale, next?: string) => `/${l}/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`,
  newCircle: (l: Locale) => `/${l}/circles/new`,
  circle: (l: Locale, circleId: string) => `/${l}/circles/${encodeURIComponent(circleId)}`,
  manage: (l: Locale, circleId: string) => `/${l}/circles/${encodeURIComponent(circleId)}/manage`,
  /** The manage screen with the join-link card in focus: where a freshly created circle lands. */
  manageShare: (l: Locale, circleId: string) => `/${l}/circles/${encodeURIComponent(circleId)}/manage#${SHARE_ANCHOR}`,
};

const PLACEHOLDER_ORIGIN = "http://santa.invalid";

/**
 * Accepts `next` only if it is a same-site relative path ("/ru/circles/abc?x=1").
 * Rejects absolute and protocol-relative URLs, backslash tricks, control characters and
 * anything pointing back at an invite (so a token can never ride along in a URL).
 */
export function safeNext(raw: string | null | undefined, fallback: string): string {
  if (!raw || raw.length > 512) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  let url: URL;
  try {
    url = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return fallback;
  if (url.pathname.startsWith("/api/") || /^\/[^/]+\/invite(\/|$)/.test(url.pathname)) return fallback;
  return `${url.pathname}${url.search}`;
}

/** A join or restore link (`/{locale}/invite#token`). The token lives in the fragment only. */
export function buildInviteLink(origin: string, locale: Locale, token: string): string {
  return `${origin}${invitePath(locale)}#${token}`;
}

/** Remembers the chosen locale for `/` and signed-out visits (one year). */
export function writeLocaleCookie(locale: Locale): void {
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax${secure}`;
}
