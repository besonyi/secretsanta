import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { Prisma } from "@prisma/client";
import type { Role } from "@/contracts/santa";
import { database } from "./db";
import { ApiError } from "./errors";

const hour = 60 * 60 * 1000;
const day = 24 * hour;
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const inviteLifetime = 7 * day;

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const universalInvitePrefix = "u";
const universalInviteIdLength = 22;
const universalInviteSignatureLength = 20;

function inviteSecret() {
  return process.env.INVITE_SECRET ?? process.env.DATABASE_URL ?? "local-development-secret";
}

export function universalInviteToken(circleId: string) {
  const id = Buffer.from(circleId.replaceAll("-", ""), "hex").toString("base64url");
  const signature = createHmac("sha256", inviteSecret()).update(`circle:${circleId}`).digest("base64url")
    .slice(0, universalInviteSignatureLength);
  return `${universalInvitePrefix}${id}${signature}`;
}

export function universalInviteCircleId(token: string) {
  if (!token.startsWith(universalInvitePrefix) || token.length !== 1 + universalInviteIdLength + universalInviteSignatureLength) {
    return null;
  }
  try {
    const id = Buffer.from(token.slice(1, 1 + universalInviteIdLength), "base64url").toString("hex");
    if (id.length !== 32) return null;
    const circleId = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
    const expected = createHmac("sha256", inviteSecret()).update(`circle:${circleId}`).digest("base64url")
      .slice(0, universalInviteSignatureLength);
    const actual = Buffer.from(token.slice(1 + universalInviteIdLength));
    if (actual.length !== Buffer.byteLength(expected) || !timingSafeEqual(actual, Buffer.from(expected))) return null;
    return circleId;
  } catch {
    return null;
  }
}

export function requireOrigin(request: Request) {
  const expected = process.env.APP_ORIGIN;
  const origin = expected && URL.canParse(expected) ? new URL(expected) : null;
  if (!origin || !["http:", "https:"].includes(origin.protocol) ||
      origin.origin !== expected || request.headers.get("origin") !== expected) {
    throw new ApiError("FORBIDDEN");
  }
}

export function sessionCookieName(role: Role, circleId: string) {
  const prefix = process.env.NODE_ENV === "production" ? "__Host-" : "";
  return `${prefix}sc_${role}_${circleId}`;
}

export function privateCookie(name: string, token: string, lifetime: number) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${lifetime / 1000}${secure}`;
}

export function sessionToken(request: Request, cookieName: string) {
  const prefix = `${cookieName}=`;
  const entry = request.headers.get("cookie")?.split(";").find((value) => value.trimStart().startsWith(prefix));
  const token = entry?.trimStart().slice(prefix.length);
  return token && tokenPattern.test(token) ? token : null;
}

export async function requireSession(tx: Prisma.TransactionClient, request: Request, circleId: string, role: Role) {
  const token = sessionToken(request, sessionCookieName(role, circleId));
  if (!token) throw new ApiError("UNAUTHORIZED");

  const access = await tx.access.findUnique({
    where: { tokenHash: hashToken(token), circleId, role, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { participantId: true },
  });
  if (!access || (role === "participant" && !access.participantId)) throw new ApiError("UNAUTHORIZED");
  return access.participantId;
}

const requestLimits = { create: 20, accept: 120, register: 10, login: 30, "login-account": 8 };

export async function rateLimit(request: Request, operation: keyof typeof requestLimits, username?: string) {
  // Render Cloudflare public ingress validates CF-Connecting-IP. Local callers share a bucket.
  const renderIp = process.env.RENDER === "true" ? request.headers.get("cf-connecting-ip") : null;
  const client = renderIp && isIP(renderIp) ? renderIp : "shared";
  const key = hashToken(username ? `${operation}:${client}:${username}` : `${operation}:${client}`);
  const limit = requestLimits[operation];
  const now = new Date();
  const expiresAt = new Date(now.getTime() + hour);
  const count = await database().$executeRaw`
    INSERT INTO "RateLimit" ("key", "count", "expiresAt") VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."expiresAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "expiresAt" = CASE WHEN "RateLimit"."expiresAt" <= ${now} THEN ${expiresAt} ELSE "RateLimit"."expiresAt" END
    WHERE "RateLimit"."expiresAt" <= ${now} OR "RateLimit"."count" < ${limit}
  `;
  if (!count) throw new ApiError("RATE_LIMITED");

  // Bound cleanup work so stale buckets do not accumulate under varying client addresses.
  await database().$executeRaw`
    DELETE FROM "RateLimit" WHERE "key" IN (
      SELECT "key" FROM "RateLimit" WHERE "expiresAt" <= ${now}
      ORDER BY "expiresAt" LIMIT 20 FOR UPDATE SKIP LOCKED
    )
  `;
}
