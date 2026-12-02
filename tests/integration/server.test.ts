import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { endpoints, type ApiResult, type ErrorCode, type Operations } from "@/contracts/santa";
import { GET as health } from "@/app/api/health/route";
import { POST as create } from "@/app/api/circles/route";
import { GET as organizer } from "@/app/api/circles/[circleId]/organizer/route";
import { GET as participant } from "@/app/api/circles/[circleId]/participant/route";
import { POST as issue } from "@/app/api/circles/[circleId]/invitations/route";
import { POST as revoke } from "@/app/api/circles/[circleId]/invitations/revoke/route";
import { PUT as updateExclusions } from "@/app/api/circles/[circleId]/exclusions/route";
import { PATCH as updateWish } from "@/app/api/circles/[circleId]/wish/route";
import { POST as performDraw } from "@/app/api/circles/[circleId]/draw/route";
import { POST as accept } from "@/app/api/invitations/accept/route";
import { database } from "@/server/db";
import { hashToken, sessionCookieName } from "@/server/security";

const origin = "https://santa.example.test";
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const url = URL.canParse(testDatabaseUrl) ? new URL(testDatabaseUrl) : null;
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !/^\/[^/]+_test$/.test(url.pathname)) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated PostgreSQL database whose name ends in _test");
  }
}
const circleIds: string[] = [];
const clientIp = `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
const rateKeys = ["create", "accept"].map((operation) => hashToken(`${operation}:${clientIp}`));
type Op = keyof Operations;
type Context = Parameters<typeof organizer>[1];
type CookieOptions = { cookie?: string; origin?: string };
type Handler = (request: Request, context: Context) => Promise<Response>;

const handlers: Record<Op, Handler> = {
  createCircle: create,
  acceptInvitation: accept,
  organizer,
  participant,
  issueInvitation: issue,
  revokeInvitation: revoke,
  updateWish,
  updateExclusions,
  draw: performDraw,
};

async function run<O extends Op>(
  op: O,
  id: string,
  input: Operations[O]["input"],
  options: CookieOptions = {},
) {
  const { method, path } = endpoints[op];
  const headers = new Headers({
    "content-type": "application/json",
    "cf-connecting-ip": clientIp,
    origin: options.origin ?? origin,
  });
  if (options.cookie) headers.set("cookie", options.cookie);
  const request = new Request(origin + path(id), { method, headers, body: JSON.stringify(input) });
  const response = await handlers[op](request, { params: Promise.resolve({ circleId: id }) });
  const result: ApiResult<Operations[O]["output"]> = await response.json();
  return { response, result };
}

function data<T>(result: ApiResult<T>) {
  if (!result.ok) throw new Error(`Unexpected API response: ${result.error.code}`);
  return result.data;
}

function cookieFrom(response: Response) {
  const header = response.headers.get("set-cookie");
  if (!header) throw new Error("Session cookie missing");
  return header.split(";", 1)[0];
}

function expectError(result: ApiResult<unknown>, code: ErrorCode) {
  expect(result).toEqual({ ok: false, error: { code } });
}

async function circle() {
  const { result, response } = await run("createCircle", "", { title: "Synthetic circle" });
  const { circleId } = data(result);
  circleIds.push(circleId);
  return { id: circleId, cookie: cookieFrom(response) };
}

async function issueToken(id: string, cookie: string, name: string) {
  const { result } = await run("issueInvitation", id, { name }, { cookie });
  return data(result).token;
}

async function joinCircle(id: string, cookie: string, name: string) {
  const token = await issueToken(id, cookie, name);
  const response = await run("acceptInvitation", "", { token, name });
  expect(data(response.result).circleId).toBe(id);
  return { name, cookie: cookieFrom(response.response) };
}

async function acceptedCircle(names: string[]) {
  const { id, cookie } = await circle();
  const guests = [];
  for (const name of names) guests.push(await joinCircle(id, cookie, name));
  return { id, cookie, guests };
}

describe.skipIf(!testDatabaseUrl)("SantaCircle PostgreSQL API", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", testDatabaseUrl);
    vi.stubEnv("APP_ORIGIN", origin);
    vi.stubEnv("RENDER", "true");
  });

  afterAll(async () => {
    try {
      await database().circle.deleteMany({ where: { id: { in: circleIds } } });
      await database().rateLimit.deleteMany({ where: { key: { in: rateKeys } } });
    } finally {
      await database().$disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("answers health against the migrated database and rejects foreign or missing origins", async () => {
    const check = await health();
    expect(check.status).toBe(200);
    expect(await check.json()).toEqual({ ok: true });

    const request = new Request(origin + endpoints.createCircle.path(), { method: "POST" });
    expect((await create(request)).status).toBe(403);
    const foreign = await run("createCircle", "", { title: "Synthetic circle" }, {
      origin: "https://foreign.example.test",
    });
    expectError(foreign.result, "FORBIDDEN");
  });

  it("validates input before redemption and grants only one session for concurrent acceptance", async () => {
    const { id, cookie } = await circle();
    const token = await issueToken(id, cookie, "One recipient");
    expect(await database().invitation.findUnique({ where: { tokenHash: token } })).toBeNull();
    const badName = await run("acceptInvitation", "", { token, name: " " });
    expectError(badName.result, "INVALID_INPUT");

    const attempts = await Promise.all([
      run("acceptInvitation", "", { token, name: "First" }),
      run("acceptInvitation", "", { token, name: "Second" }),
    ]);
    expect(attempts.map(({ response }) => response.status).sort()).toEqual([200, 409]);
    const accepted = attempts.find(({ result }) => result.ok)!;
    const rejected = attempts.find(({ result }) => !result.ok)!;
    expectError(rejected.result, "TOKEN_USED");
    expect(rejected.response.headers.get("set-cookie")).toBeNull();
    expect(data(accepted.result).circleId).toBe(id);
    expect(accepted.response.headers.get("set-cookie")).toMatch(/; HttpOnly; SameSite=Lax;/);
    expect(accepted.response.headers.get("cache-control")).toContain("no-store");
    expect(accepted.response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await database().access.count({ where: { circleId: id, role: "participant" } })).toBe(1);
  });

  it("blocks expired invitations until they are revoked and removes their exclusions", async () => {
    const { id, cookie } = await acceptedCircle(["First", "Second"]);
    const token = await issueToken(id, cookie, "Pending");
    const expired = await database().invitation.update({
      where: { tokenHash: hashToken(token) }, data: { expiresAt: new Date(0) },
    });
    const view = data((await run("organizer", id, undefined, { cookie })).result);
    const first = view.participants.find(({ name }) => name === "First")!;
    const exclusion = { giverId: first.id, recipientId: expired.participantId };
    expect(data((await run("updateExclusions", id, { exclusions: [exclusion] }, { cookie })).result)).toBeNull();
    expectError((await run("acceptInvitation", "", { token, name: "Pending" })).result, "EXPIRED_TOKEN");
    expectError((await run("draw", id, {}, { cookie })).result, "PENDING_INVITATIONS");
    expect(data((await run("revokeInvitation", id, { participantId: expired.participantId }, { cookie })).result)).toBeNull();
    expectError((await run("acceptInvitation", "", { token, name: "Pending" })).result, "INVALID_TOKEN");
    expect(data((await run("organizer", id, undefined, { cookie })).result)).toMatchObject({
      exclusions: [], participants: expect.arrayContaining([expect.objectContaining({ invitationStatus: "REVOKED" })]),
    });
    expect(data((await run("draw", id, {}, { cookie })).result)).toBeNull();
  });

  it("scopes each session to its role and circle and rejects expired or revoked sessions", async () => {
    const { id, cookie, guests: [guest] } = await acceptedCircle(["First"]);
    const other = await circle();
    expectError((await run("organizer", id, undefined, { cookie: guest.cookie })).result, "UNAUTHORIZED");
    expectError((await run("participant", id, undefined, { cookie })).result, "UNAUTHORIZED");
    expectError((await run("organizer", other.id, undefined, { cookie })).result, "UNAUTHORIZED");
    expectError((await run("updateWish", other.id, { wish: "Other" }, { cookie: guest.cookie })).result, "UNAUTHORIZED");
    const token = guest.cookie.slice(guest.cookie.indexOf("=") + 1);
    const renamed = `${sessionCookieName("organizer", id)}=${token}`;
    expectError((await run("draw", id, {}, { cookie: renamed })).result, "UNAUTHORIZED");
    expectError((await run("draw", id, {}, { cookie })).result, "TOO_FEW_PARTICIPANTS");

    const where = { tokenHash: hashToken(token) };
    await database().access.update({ where, data: { expiresAt: new Date(0) } });
    expectError((await run("participant", id, undefined, { cookie: guest.cookie })).result, "UNAUTHORIZED");
    await database().access.update({
      where, data: { expiresAt: new Date(Date.now() + 60_000), revokedAt: new Date() },
    });
    expectError((await run("participant", id, undefined, { cookie: guest.cookie })).result, "UNAUTHORIZED");
  });

  it("returns each guest only their recipient and permits wish edits after the draw", async () => {
    const { id, cookie, guests } = await acceptedCircle(["First", "Second", "Third"]);
    for (const guest of guests) {
      const own = await run("participant", id, undefined, { cookie: guest.cookie });
      expect(data(own.result).recipient).toBeNull();
      const saved = await run("updateWish", id, { wish: `Wish of ${guest.name}` }, { cookie: guest.cookie });
      expect(data(saved.result)).toBeNull();
    }

    expect(data((await run("draw", id, {}, { cookie })).result)).toBeNull();
    const overview = data((await run("organizer", id, undefined, { cookie })).result);
    expect(overview).toEqual({
      circle: { id, title: "Synthetic circle", status: "DRAWN" },
      participants: guests.map(({ name }) => ({ id: expect.any(String), name, invitationStatus: "ACCEPTED" })),
      exclusions: [],
    });
    const recipients = new Set<string>();
    for (const guest of guests) {
      const own = data((await run("participant", id, undefined, { cookie: guest.cookie })).result);
      expect(own).toEqual({
        circle: overview.circle,
        name: guest.name,
        wish: `Wish of ${guest.name}`,
        recipient: { name: expect.any(String), wish: `Wish of ${own.recipient?.name}` },
      });
      expect(own.recipient?.name).not.toBe(guest.name);
      recipients.add(own.recipient!.name);
    }
    expect(recipients).toEqual(new Set(guests.map(({ name }) => name)));
    expect(data((await run("updateWish", id, { wish: "Updated wish" }, { cookie: guests[0].cookie })).result)).toBeNull();
  });

  it("rejects cross-circle exclusions and rolls back an impossible draw", async () => {
    const { id, cookie } = await acceptedCircle(["First", "Second"]);
    const other = await acceptedCircle(["Third"]);
    const [first, second] = data((await run("organizer", id, undefined, { cookie })).result).participants;
    const [third] = data((await run("organizer", other.id, undefined, { cookie: other.cookie })).result).participants;
    const invalid = [{ giverId: first.id, recipientId: third.id }];
    expectError((await run("updateExclusions", id, { exclusions: invalid }, { cookie })).result, "INVALID_INPUT");

    const impossible = [{ giverId: first.id, recipientId: second.id }];
    expect(data((await run("updateExclusions", id, { exclusions: impossible }, { cookie })).result)).toBeNull();
    expectError((await run("draw", id, {}, { cookie })).result, "NO_MATCH");
    expect(await database().assignment.count({ where: { circleId: id } })).toBe(0);
    expect(data((await run("organizer", id, undefined, { cookie })).result)).toMatchObject({
      circle: { status: "OPEN" }, exclusions: impossible,
    });
  });

  it("serializes two draws and preserves the original assignment", async () => {
    const { id, cookie } = await acceptedCircle(["First", "Second", "Third"]);
    const responses = await Promise.all([
      run("draw", id, {}, { cookie }),
      run("draw", id, {}, { cookie }),
    ]);
    expect(responses.map(({ response }) => response.status).sort()).toEqual([200, 409]);
    expectError(responses.find(({ result }) => !result.ok)!.result, "ALREADY_DRAWN");
    const where = { circleId: id };
    const orderBy = { giverId: "asc" } as const;
    const original = await database().assignment.findMany({ where, orderBy });
    expect(original).toHaveLength(3);
    expectError((await run("draw", id, {}, { cookie })).result, "ALREADY_DRAWN");
    expect(await database().assignment.findMany({ where, orderBy })).toEqual(original);
  });

  it("serializes the draw with issuance and exclusion changes", async () => {
    const first = await acceptedCircle(["First", "Second"]);
    const [runDraw, newInvite] = await Promise.all([
      run("draw", first.id, {}, { cookie: first.cookie }),
      run("issueInvitation", first.id, { name: "Third" }, { cookie: first.cookie }),
    ]);
    if (runDraw.result.ok) {
      expectError(newInvite.result, "ALREADY_DRAWN");
      expect(await database().assignment.count({ where: { circleId: first.id } })).toBe(2);
    } else {
      expectError(runDraw.result, "PENDING_INVITATIONS");
      expect(data(newInvite.result).token).toBeTruthy();
      expect(await database().assignment.count({ where: { circleId: first.id } })).toBe(0);
    }

    const { id, cookie } = await acceptedCircle(["First", "Second"]);
    const [giver, recipient] = data((await run("organizer", id, undefined, { cookie })).result).participants;
    const exclusions = [{ giverId: giver.id, recipientId: recipient.id }];
    const [drawResult, newExclusions] = await Promise.all([
      run("draw", id, {}, { cookie }),
      run("updateExclusions", id, { exclusions }, { cookie }),
    ]);
    if (drawResult.result.ok) {
      expectError(newExclusions.result, "ALREADY_DRAWN");
      expect(await database().exclusion.count({ where: { circleId: id } })).toBe(0);
    } else {
      expectError(drawResult.result, "NO_MATCH");
      expect(data(newExclusions.result)).toBeNull();
      expect(await database().assignment.count({ where: { circleId: id } })).toBe(0);
    }
  });

  it("serializes the draw with invitation redemption", async () => {
    const { id, cookie } = await acceptedCircle(["First", "Second"]);
    const token = await issueToken(id, cookie, "Third");
    const [draw, redemption] = await Promise.all([
      run("draw", id, {}, { cookie }),
      run("acceptInvitation", "", { token, name: "Third" }),
    ]);
    expect(data(redemption.result).circleId).toBe(id);
    if (!draw.result.ok) {
      expectError(draw.result, "PENDING_INVITATIONS");
      expect(await database().assignment.count({ where: { circleId: id } })).toBe(0);
      expect(data((await run("draw", id, {}, { cookie })).result)).toBeNull();
    }
    expect(await database().assignment.count({ where: { circleId: id } })).toBe(3);
  });

  it("enforces the two rate limits and accepts requests after their windows expire", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    await database().rateLimit.update({ where: { key: rateKeys[0] }, data: { count: 20, expiresAt } });
    await database().rateLimit.update({ where: { key: rateKeys[1] }, data: { count: 120, expiresAt } });
    expectError((await run("createCircle", "", { title: "Synthetic circle" })).result, "RATE_LIMITED");
    expectError((await run("acceptInvitation", "", { token: "a".repeat(43), name: "Guest" })).result, "RATE_LIMITED");
    await database().rateLimit.updateMany({ where: { key: { in: rateKeys } }, data: { expiresAt: new Date(0) } });
    await circle();
    expectError((await run("acceptInvitation", "", { token: "a".repeat(43), name: "Guest" })).result, "INVALID_TOKEN");
  });
});
