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

async function claimLegacyAccess(tx: Prisma.TransactionClient, request: Request, accountId: string) {
  const legacyCookies = new Map<string, string>();
  const prefixes = [sessionCookieName("organizer", ""), sessionCookieName("participant", "")];
  for (const entry of request.headers.get("cookie")?.split(";") ?? []) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    const name = entry.slice(0, separator).trimStart();
    const token = entry.slice(separator + 1);
    if (prefixes.some((prefix) => name.startsWith(prefix)) && tokenPattern.test(token)) {
      legacyCookies.set(hashToken(token), name);
    }
  }
  if (!legacyCookies.size) return;

  const accesses = await tx.access.findMany({
    where: { tokenHash: { in: [...legacyCookies.keys()] }, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { tokenHash: true, circleId: true, role: true, participantId: true },
    orderBy: [{ circleId: "asc" }, { participantId: "asc" }],
  });
  const authorized = accesses.filter(({ tokenHash, circleId, role }) =>
    legacyCookies.get(tokenHash) === sessionCookieName(role, circleId));
  if (!authorized.length) return;

  // Serialize ownership claims with invitation acceptance, in the same circle order.
  const ids = [...new Set(authorized.map(({ circleId }) => circleId))];
  await tx.$queryRaw`
    SELECT "id" FROM "Circle"
    WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY "id" FOR UPDATE
  `;
  const organizerCircles = authorized.filter(({ role }) => role === "organizer").map(({ circleId }) => circleId);
  if (organizerCircles.length) {
    await tx.circle.updateMany({
      where: { id: { in: organizerCircles }, organizerId: null }, data: { organizerId: accountId },
    });
  }
  for (const { circleId, participantId } of authorized) {
    if (!participantId || await tx.participant.findUnique({
      where: { circleId_accountId: { circleId, accountId } }, select: { id: true },
    })) continue;

    await tx.participant.updateMany({
      where: { circleId, id: participantId, accountId: null, invitation: { status: "ACCEPTED" } },
      data: { accountId },
    });
  }
}

async function openAccountSession(tx: Prisma.TransactionClient, request: Request, organizerId: string) {
  const token = newToken();
  await claimLegacyAccess(tx, request, organizerId);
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
  const account = await findAccount(tx, request);
  if (!account) throw new ApiError("UNAUTHORIZED");
  return account;
}

export async function findAccount(tx: Prisma.TransactionClient, request: Request) {
  const token = sessionToken(request, accountCookieName());
  if (!token) return null;
  const session = await tx.organizerSession.findUnique({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    select: { organizer: { select: { id: true, username: true } } },
  });
  return session?.organizer ?? null;
}
