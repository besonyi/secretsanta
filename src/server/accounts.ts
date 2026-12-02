import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { OrganizerCredentials } from "@/contracts/santa";
import { database } from "./db";
import { ApiError } from "./errors";
import { hashToken, newToken, privateCookie, sessionCookieName, sessionToken, tokenPattern } from "./security";

const accountSessionLifetime = 30 * 24 * 60 * 60 * 1000;
const scryptOptions = { N: 32_768, r: 8, p: 3, maxmem: 40 * 1024 * 1024 };
const dummyPasswordHash = `${"00".repeat(16)}.${"00".repeat(32)}`;

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function accountCookieName() {
  return process.env.NODE_ENV === "production" ? "__Host-sc_account" : "sc_account";
}

async function claimLegacyCircles(tx: Prisma.TransactionClient, request: Request, organizerId: string) {
  const legacyCookies = new Map<string, string>();
  const prefix = sessionCookieName("organizer", "");
  for (const entry of request.headers.get("cookie")?.split(";") ?? []) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    const name = entry.slice(0, separator).trimStart();
    const token = entry.slice(separator + 1);
    if (name.startsWith(prefix) && tokenPattern.test(token)) legacyCookies.set(hashToken(token), name);
  }
  if (!legacyCookies.size) return;

  const accesses = await tx.access.findMany({
    where: { tokenHash: { in: [...legacyCookies.keys()] }, role: "organizer", revokedAt: null, expiresAt: { gt: new Date() } },
    select: { tokenHash: true, circleId: true },
  });
  const circleIds = accesses
    .filter(({ tokenHash, circleId }) => legacyCookies.get(tokenHash) === sessionCookieName("organizer", circleId))
    .map(({ circleId }) => circleId);
  if (circleIds.length) {
    await tx.circle.updateMany({ where: { id: { in: circleIds }, organizerId: null }, data: { organizerId } });
  }
}

async function openAccountSession(tx: Prisma.TransactionClient, request: Request, organizerId: string) {
  const token = newToken();
  await claimLegacyCircles(tx, request, organizerId);
  await tx.organizerSession.create({
    data: { tokenHash: hashToken(token), organizerId, expiresAt: new Date(Date.now() + accountSessionLifetime) },
  });
  return { data: null, cookie: privateCookie(accountCookieName(), token, accountSessionLifetime) };
}

export async function registerOrganizer(request: Request, { username, password }: OrganizerCredentials) {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt);
  const passwordHash = `${salt.toString("hex")}.${key.toString("hex")}`;
  try {
    return await database().$transaction(async (tx) => {
      const account = await tx.organizerAccount.create({ data: { username, passwordHash }, select: { id: true } });
      return openAccountSession(tx, request, account.id);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError("USERNAME_TAKEN");
    }
    throw error;
  }
}

export async function loginOrganizer(request: Request, { username, password }: OrganizerCredentials) {
  const account = await database().organizerAccount.findUnique({
    where: { username }, select: { id: true, passwordHash: true },
  });
  const [salt, expected] = (account?.passwordHash ?? dummyPasswordHash).split(".");
  const actual = await derivePassword(password, Buffer.from(salt, "hex"));
  if (!timingSafeEqual(actual, Buffer.from(expected, "hex")) || !account) {
    throw new ApiError("INVALID_CREDENTIALS");
  }
  return database().$transaction((tx) => openAccountSession(tx, request, account.id));
}

export async function logoutOrganizer(request: Request) {
  const name = accountCookieName();
  const token = sessionToken(request, name);
  if (token) await database().organizerSession.deleteMany({ where: { tokenHash: hashToken(token) } });
  return { data: null, cookie: privateCookie(name, "", 0) };
}

export async function requireOrganizerAccount(tx: Prisma.TransactionClient, request: Request) {
  const token = sessionToken(request, accountCookieName());
  if (!token) throw new ApiError("UNAUTHORIZED");
  const session = await tx.organizerSession.findUnique({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    select: { organizer: { select: { id: true, username: true } } },
  });
  if (!session) throw new ApiError("UNAUTHORIZED");
  return session.organizer;
}
