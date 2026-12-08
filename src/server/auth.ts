import { hash, verify } from "@node-rs/argon2";
import {
  SESSION_TTL_DAYS,
  isLocale,
  type AccountDto,
  type Locale,
  type SignInRequest,
  type SignUpRequest,
} from "@/contracts/santa";
import { db } from "./db";
import { AppError, isUniqueViolation } from "./errors";
import { clearSessionCookie, clientIp, localeCookie, readCookie, sessionCookie, sessionCookieName, type RequestContext } from "./http";
import { LIMITS, hit } from "./rate-limit";
import { addDays, hashToken, newToken } from "./tokens";

/** Case-insensitive uniqueness key for a nickname. */
export const nicknameKey = (nickname: string) => nickname.trim().normalize("NFC").toLowerCase();

/** Renew a session's expiry at most this often, to avoid a write on every request. */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

// @node-rs/argon2 defaults to argon2id (m=19456 KiB, t=2, p=1), the OWASP baseline.
const hashPassword = (password: string) => hash(password);

let dummyHash: Promise<string> | undefined;
/** Verified against when the nickname does not exist, so both failures take similar time. */
const getDummyHash = () => (dummyHash ??= hashPassword("santa-circle-dummy-password"));

type AccountRow = { id: string; nickname: string; locale: string };

export const toAccountDto = (a: AccountRow): AccountDto => ({
  id: a.id,
  nickname: a.nickname,
  locale: isLocale(a.locale) ? a.locale : "ru",
});

async function startSession(ctx: RequestContext, account: AccountRow): Promise<void> {
  const token = newToken();
  const now = new Date();
  await db().session.create({
    data: { tokenHash: hashToken(token), accountId: account.id, lastUsedAt: now, expiresAt: addDays(now, SESSION_TTL_DAYS) },
  });
  ctx.cookies.push(sessionCookie(token), localeCookie(toAccountDto(account).locale));
}

export async function signUp(ctx: RequestContext, input: SignUpRequest): Promise<AccountDto> {
  if (!hit(LIMITS.signupPerIp, clientIp(ctx.req))) throw new AppError("RATE_LIMITED");
  const key = nicknameKey(input.nickname);
  const existing = await db().account.findUnique({ where: { nicknameKey: key }, select: { id: true } });
  if (existing) throw new AppError("NICKNAME_TAKEN");
  const passwordHash = await hashPassword(input.password);
  let account: AccountRow;
  try {
    account = await db().account.create({
      data: { nickname: input.nickname.normalize("NFC"), nicknameKey: key, passwordHash, locale: input.locale },
      select: { id: true, nickname: true, locale: true },
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("NICKNAME_TAKEN");
    throw e;
  }
  await startSession(ctx, account);
  return toAccountDto(account);
}

export async function signIn(ctx: RequestContext, input: SignInRequest): Promise<AccountDto> {
  const key = nicknameKey(input.nickname);
  // Count both limits on every attempt (no short-circuit), then refuse if either is exceeded.
  const byNick = hit(LIMITS.signinPerNickname, key);
  const byIp = hit(LIMITS.signinPerIp, clientIp(ctx.req));
  if (!byNick || !byIp) throw new AppError("RATE_LIMITED");

  const account = await db().account.findUnique({
    where: { nicknameKey: key },
    select: { id: true, nickname: true, locale: true, passwordHash: true },
  });
  const valid = await verify(account?.passwordHash ?? (await getDummyHash()), input.password).catch(() => false);
  if (!account || !valid) throw new AppError("INVALID_CREDENTIALS");
  await startSession(ctx, account);
  return toAccountDto(account);
}

/** Revokes the current session (if any) and clears the cookie. Idempotent. */
export async function signOut(ctx: RequestContext): Promise<null> {
  const token = readCookie(ctx.req, sessionCookieName());
  if (token) {
    await db().session.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  ctx.cookies.push(clearSessionCookie());
  return null;
}

export type Authenticated = { account: AccountDto; sessionId: string };

/**
 * Resolves the session cookie to an account, or null. Unexpired, unrevoked sessions are renewed
 * (sliding 90 days) at most once a day, re-sending the cookie with a fresh Max-Age.
 */
export async function authenticate(ctx: RequestContext): Promise<Authenticated | null> {
  const token = readCookie(ctx.req, sessionCookieName());
  if (!token || token.length > 128) return null;
  const now = new Date();
  const session = await db().session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, expiresAt: true, revokedAt: true, lastUsedAt: true, account: { select: { id: true, nickname: true, locale: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= now) return null;
  if (now.getTime() - session.lastUsedAt.getTime() >= RENEW_AFTER_MS) {
    await db().session.update({
      where: { id: session.id },
      data: { lastUsedAt: now, expiresAt: addDays(now, SESSION_TTL_DAYS) },
    });
    ctx.cookies.push(sessionCookie(token));
  }
  return { account: toAccountDto(session.account), sessionId: session.id };
}

export async function requireAccount(ctx: RequestContext): Promise<AccountDto> {
  const auth = await authenticate(ctx);
  if (!auth) throw new AppError("UNAUTHENTICATED");
  return auth.account;
}

export async function updateLocale(ctx: RequestContext, accountId: string, locale: Locale): Promise<AccountDto> {
  const account = await db().account.update({
    where: { id: accountId },
    data: { locale },
    select: { id: true, nickname: true, locale: true },
  });
  ctx.cookies.push(localeCookie(locale));
  return toAccountDto(account);
}
