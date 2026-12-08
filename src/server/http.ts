import type { z } from "zod";
import { ERROR_STATUS, LOCALE_COOKIE, SESSION_TTL_DAYS, type ApiResponse, type ErrorCode, type Locale } from "@/contracts/santa";
import { AppError } from "./errors";

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * Secure cookies in production, unless the app is served over plain http (APP_ORIGIN http://…,
 * e.g. a homelab `http://secretsanta.lab`), where browsers would drop them.
 */
const secureCookies = () => isProduction() && !process.env.APP_ORIGIN?.trim().startsWith("http://");

/** `__Host-` prefix with Secure cookies (requires Secure, Path=/, no Domain). */
export const sessionCookieName = () => (secureCookies() ? "__Host-santa_session" : "santa_session");

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const raw = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function serialize(name: string, value: string, maxAgeSeconds: number, httpOnly: boolean): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", `Max-Age=${maxAgeSeconds}`, "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (secureCookies()) parts.push("Secure");
  return parts.join("; ");
}

export const sessionCookie = (token: string) =>
  serialize(sessionCookieName(), token, SESSION_TTL_DAYS * 86_400, true);
export const clearSessionCookie = () => serialize(sessionCookieName(), "", 0, true);
/** Readable by the client (not HttpOnly): the UI uses it to pick the locale. */
export const localeCookie = (locale: Locale) => serialize(LOCALE_COOKIE, locale, 365 * 86_400, false);

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

/**
 * Client IP for rate limiting. Clients can put anything at the front of `x-forwarded-for`, so
 * we count from the right: each trusted proxy in front of the app appends one entry.
 * `TRUSTED_PROXY_HOPS` (default 1: Render's load balancer) says how many entries to skip back.
 */
export function clientIp(req: Request): string {
  const hops = Math.max(1, Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? "1", 10) || 1);
  const entries = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return entries[Math.max(0, entries.length - hops)] || "unknown";
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function expectedOrigin(req: Request): string | null {
  const configured = process.env.APP_ORIGIN?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  // Fail closed in production when APP_ORIGIN is missing; in development accept same-origin.
  if (isProduction()) return null;
  try {
    return new URL(req.url).origin;
  } catch {
    return null;
  }
}

export function checkOrigin(req: Request): void {
  if (!MUTATING.has(req.method.toUpperCase())) return;
  const origin = req.headers.get("origin");
  const expected = expectedOrigin(req);
  if (!origin || !expected || origin !== expected) throw new AppError("CSRF");
}

/** Parses the JSON body against a contract schema; failures are `VALIDATION` with field names. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("VALIDATION", []);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".")).filter(Boolean))];
    throw new AppError("VALIDATION", fields);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/** Every API response may carry private data: never cache it, never leak the URL via Referer. */
const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

function json<T>(body: ApiResponse<T>, status: number, cookies: string[]): Response {
  const headers = new Headers(BASE_HEADERS);
  for (const c of cookies) headers.append("Set-Cookie", c);
  return Response.json(body, { status, headers });
}

export const errorResponse = (code: ErrorCode, fields?: string[], cookies: string[] = []) =>
  json<never>({ ok: false, error: fields ? { code, fields } : { code } }, ERROR_STATUS[code], cookies);

/** Per-request context handed to route bodies: collected Set-Cookie values. */
export type RequestContext = { req: Request; cookies: string[] };

type RouteParams = Record<string, string>;
type RouteArgs<P extends RouteParams> = { params: Promise<P> };

/**
 * Wraps a route body: CSRF check for mutating methods, `ApiResponse` envelope, cookies,
 * private headers, and error mapping. Unexpected errors become `INTERNAL`; only the error
 * class/code is logged, never request data.
 */
export function route<P extends RouteParams = RouteParams, T = unknown>(
  body: (ctx: RequestContext, params: P) => Promise<T>,
  options: { status?: number } = {},
) {
  return async (req: Request, args?: RouteArgs<P>): Promise<Response> => {
    const ctx: RequestContext = { req, cookies: [] };
    try {
      checkOrigin(req);
      const params = (args?.params ? await args.params : {}) as P;
      const data = await body(ctx, params);
      return json<T>({ ok: true, data }, options.status ?? 200, ctx.cookies);
    } catch (e) {
      if (e instanceof AppError) return errorResponse(e.code, e.fields, ctx.cookies);
      const tag = typeof e === "object" && e !== null ? ((e as { code?: unknown }).code ?? (e as Error).name) : "unknown";
      console.error(`[api] ${req.method} INTERNAL (${String(tag)})`);
      return errorResponse("INTERNAL");
    }
  };
}
