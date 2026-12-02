import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { endpoints, type ApiResult, type ErrorCode, type Operations } from "@/contracts/santa";
import { GET as health } from "@/app/api/health/route";
import { GET as list, POST as create } from "@/app/api/circles/route";
import { GET as organizer } from "@/app/api/circles/[circleId]/organizer/route";
import { GET as participant } from "@/app/api/circles/[circleId]/participant/route";
import { POST as issue } from "@/app/api/circles/[circleId]/invitations/route";
import { POST as revoke } from "@/app/api/circles/[circleId]/invitations/revoke/route";
import { PUT as updateExclusions } from "@/app/api/circles/[circleId]/exclusions/route";
import { PATCH as updateWish } from "@/app/api/circles/[circleId]/wish/route";
import { POST as performDraw } from "@/app/api/circles/[circleId]/draw/route";
import { POST as accept } from "@/app/api/invitations/accept/route";
import { POST as login } from "@/app/api/organizer/login/route";
import { POST as logout } from "@/app/api/organizer/logout/route";
import { POST as register } from "@/app/api/organizer/register/route";
import { GET as listParticipantCircles } from "@/app/api/participant/circles/route";
import { database } from "@/server/db";
import { hashToken, newToken, sessionCookieName } from "@/server/security";

const origin = "https://santa.example.test";
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  const url = URL.canParse(testDatabaseUrl) ? new URL(testDatabaseUrl) : null;
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !/^\/[^/]+_test$/.test(url.pathname)) {
    throw new Error("TEST_DATABASE_URL must point to a dedicated PostgreSQL database whose name ends in _test");
  }
}
const circleIds: string[] = [];
const usernames: string[] = [];
const clientIp = `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;
const rateKeys = ["create", "accept", "register", "login"].map((operation) => hashToken(`${operation}:${clientIp}`));
const password = "test-organizer-password";
let ownerCookie: string;
const guestCookies: string[] = [];
type Op = keyof Operations;
type Context = Parameters<typeof organizer>[1];
type CookieOptions = { cookie?: string; origin?: string; ip?: string };
type Handler = (request: Request, context: Context) => Promise<Response>;

const handlers: Record<Op, Handler> = {
  registerOrganizer: register,
  loginOrganizer: login,
  logoutOrganizer: logout,
  listCircles: list,
  listParticipantCircles,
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
    "cf-connecting-ip": options.ip ?? clientIp,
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

async function account(legacyCookie?: string) {
  const username = `test-${randomBytes(6).toString("hex")}`;
  const ip = `${clientIp}:${usernames.length.toString(16)}`;
  usernames.push(username);
  rateKeys.push(hashToken(`register:${ip}`));
  rateKeys.push(hashToken(`login-account:${clientIp}:${username}`));
  const { result, response } = await run(
    "registerOrganizer", "", { username: username.toUpperCase(), password }, { cookie: legacyCookie, ip },
  );
  expect(data(result)).toBeNull();
  expect(response.headers.get("set-cookie")).toMatch(/; HttpOnly; SameSite=Lax;/);
  return { username, cookie: cookieFrom(response) };
}

async function circle(cookie = ownerCookie) {
  const { result } = await run("createCircle", "", { title: "Synthetic circle" }, { cookie });
  const { circleId } = data(result);
  circleIds.push(circleId);
  return { id: circleId, cookie };
}

async function issueToken(id: string, cookie: string, name: string) {
  const { result } = await run("issueInvitation", id, { name }, { cookie });
  return data(result).token;
}

async function issueUniversalToken(id: string, cookie: string) {
  const { result } = await run("issueInvitation", id, {}, { cookie });
  return data(result).token;
}

async function legacyParticipant(id: string, organizerCookie: string, name: string) {
  const token = await issueToken(id, organizerCookie, name);
  const invite = await database().invitation.update({
    where: { tokenHash: hashToken(token) }, data: { status: "ACCEPTED" },
  });
  const session = newToken();
  await database().access.create({
    data: { circleId: id, participantId: invite.participantId, role: "participant",
      tokenHash: hashToken(session), expiresAt: new Date(Date.now() + 60_000) },
  });
  return { name, cookie: `${sessionCookieName("participant", id)}=${session}` };
}

async function acceptedCircle(names: string[]) {
  const { id, cookie } = await circle();
  const guests = [];
  for (const [index, name] of names.entries()) {
    const token = await issueToken(id, cookie, name);
    const guestCookie = guestCookies[index];
    expect(data((await run("acceptInvitation", "", { token, name }, { cookie: guestCookie })).result))
      .toEqual({ circleId: id });
    guests.push({ name, cookie: guestCookie });
  }
  return { id, cookie, guests };
}

describe.skipIf(!testDatabaseUrl)("SantaCircle PostgreSQL API", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", testDatabaseUrl);
    vi.stubEnv("APP_ORIGIN", origin);
    vi.stubEnv("RENDER", "true");
    ownerCookie = (await account()).cookie;
    for (let i = 0; i < 3; i++) guestCookies.push((await account()).cookie);
  });

  afterAll(async () => {
    try {
      await database().circle.deleteMany({ where: { id: { in: circleIds } } });
      await database().organizerAccount.deleteMany({ where: { username: { in: usernames } } });
      await database().rateLimit.deleteMany({ where: { key: { in: rateKeys } } });
    } finally {
      await database().$disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("links guest and signed-in participation to accounts without exposing another participant's result", async () => {
    const { id, cookie: organizerCookie } = await circle();
    const legacyGuest = await legacyParticipant(id, organizerCookie, "Legacy Guest");
    const first = await account(legacyGuest.cookie);
    const second = await account(legacyGuest.cookie);
    expectError((await run("listParticipantCircles", "", undefined)).result, "UNAUTHORIZED");
    expect(data((await run("listParticipantCircles", "", undefined, { cookie: first.cookie })).result)).toEqual({
      username: first.username, circles: [{ id, title: "Synthetic circle", status: "OPEN" }],
    });
    expect(data((await run("listParticipantCircles", "", undefined, { cookie: second.cookie })).result).circles).toEqual([]);
    expectError((await run("participant", id, undefined, { cookie: legacyGuest.cookie })).result, "UNAUTHORIZED");
    expectError((await run("participant", id, undefined, { cookie: organizerCookie })).result, "UNAUTHORIZED");
    expectError((await run("organizer", id, undefined, { cookie: first.cookie })).result, "UNAUTHORIZED");

    const token = await issueToken(id, organizerCookie, "Second Guest");
    expectError((await run("acceptInvitation", "", { token, name: "Duplicate" }, { cookie: first.cookie })).result,
      "ACCOUNT_ALREADY_PARTICIPATES");
    const joined = await run("acceptInvitation", "", { token, name: "Second Guest" }, { cookie: second.cookie });
    expect(data(joined.result)).toEqual({ circleId: id });
    expect(joined.response.headers.get("set-cookie")).toBeNull();
    expect(data((await run("draw", id, {}, { cookie: organizerCookie })).result)).toBeNull();

    const { response } = await run("loginOrganizer", "", { username: first.username, password });
    const freshCookie = cookieFrom(response);
    expect(data((await run("participant", id, undefined, { cookie: freshCookie })).result).recipient?.name)
      .toBe("Second Guest");
    expect(data((await run("participant", id, undefined, { cookie: second.cookie })).result).recipient?.name)
      .toBe("Legacy Guest");
    expect(data((await run("listParticipantCircles", "", undefined, { cookie: freshCookie })).result).circles[0].status)
      .toBe("DRAWN");

    expect(data((await run("logoutOrganizer", "", {}, { cookie: freshCookie })).result)).toBeNull();
    expectError((await run("participant", id, undefined, { cookie: freshCookie })).result, "UNAUTHORIZED");
  });

  it("lets multiple accounts join through one reusable invitation link", async () => {
    const { id, cookie } = await circle();
    const token = await issueUniversalToken(id, cookie);
    const first = await account();
    const second = await account();

    expect(data((await run("acceptInvitation", "", { token, name: "Shared First" }, { cookie: first.cookie })).result))
      .toEqual({ circleId: id });
    expect(data((await run("acceptInvitation", "", { token, name: "Shared Second" }, { cookie: second.cookie })).result))
      .toEqual({ circleId: id });
    expectError((await run("acceptInvitation", "", { token, name: "Duplicate" }, { cookie: first.cookie })).result,
      "ACCOUNT_ALREADY_PARTICIPATES");

    expect(data((await run("organizer", id, undefined, { cookie })).result).participants)
      .toEqual(expect.arrayContaining([
        { id: expect.any(String), name: "Shared First", invitationStatus: "ACCEPTED" },
        { id: expect.any(String), name: "Shared Second", invitationStatus: "ACCEPTED" },
      ]));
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

  it("isolates account lists, normalizes usernames, and revokes the organizer session at sign-out", async () => {
    expectError((await run("createCircle", "", { title: "Synthetic circle" })).result, "UNAUTHORIZED");
    expectError((await run("listCircles", "", undefined)).result, "UNAUTHORIZED");

    const first = await account();
    const one = await circle(first.cookie);
    const two = await circle(first.cookie);
    const other = await account();
    await circle(other.cookie);

    const { result, response } = await run("loginOrganizer", "", { username: first.username.toUpperCase(), password });
    expect(data(result)).toBeNull();
    const newCookie = cookieFrom(response);
    expect(newCookie).not.toBe(first.cookie);
    const lists = data((await run("listCircles", "", undefined, { cookie: newCookie })).result);
    expect(lists.username).toBe(first.username);
    expect(lists.circles.map(({ id }) => id).sort()).toEqual([one.id, two.id].sort());
    expectError((await run("organizer", one.id, undefined, { cookie: other.cookie })).result, "UNAUTHORIZED");
    expectError((await run("issueInvitation", one.id, { name: "Guest" }, { cookie: other.cookie })).result, "UNAUTHORIZED");

    const loginInput = { username: first.username, password: "incorrect-test-password" };
    expectError((await run("loginOrganizer", "", loginInput)).result, "INVALID_CREDENTIALS");
    expectError((await run("registerOrganizer", "", { username: first.username, password })).result, "USERNAME_TAKEN");

    const unauthorizedLogout = await run("logoutOrganizer", "", {}, { cookie: newCookie, origin: "https://foreign.example.test" });
    expectError(unauthorizedLogout.result, "FORBIDDEN");
    expect(data((await run("listCircles", "", undefined, { cookie: newCookie })).result)).toEqual(lists);
    const signedOut = await run("logoutOrganizer", "", {}, { cookie: newCookie });
    expect(data(signedOut.result)).toBeNull();
    expect(signedOut.response.headers.get("set-cookie")).toContain("Max-Age=0");
    expectError((await run("listCircles", "", undefined, { cookie: newCookie })).result, "UNAUTHORIZED");
    expect(data((await run("listCircles", "", undefined, { cookie: first.cookie })).result)).toEqual(lists);
  });

  it("claims only legacy circles backed by matching owner cookies and preserves participant access", async () => {
    const { id, cookie } = await circle();
    const guest = await legacyParticipant(id, cookie, "Existing guest");
    expect(data((await run("updateWish", id, { wish: "Existing wish" }, { cookie: guest.cookie })).result)).toBeNull();
    await database().circle.update({ where: { id }, data: { organizerId: null } });

    const token = newToken();
    await database().access.create({
      data: { circleId: id, role: "organizer", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) },
    });
    const legacyCookie = `${sessionCookieName("organizer", id)}=${token}`;
    expectError((await run("organizer", id, undefined, { cookie: legacyCookie })).result, "UNAUTHORIZED");

    const otherCircle = await circle();
    const untrusted = await account(`${sessionCookieName("organizer", otherCircle.id)}=${token}`);
    expect(data((await run("listCircles", "", undefined, { cookie: untrusted.cookie })).result).circles).toEqual([]);
    const first = await account(legacyCookie);
    expect(data((await run("listCircles", "", undefined, first)).result).circles).toEqual([
      { id, title: "Synthetic circle", status: "OPEN" },
    ]);
    expect(data((await run("organizer", id, undefined, first)).result).participants).toMatchObject([
      { name: "Existing guest", invitationStatus: "ACCEPTED" },
    ]);

    const claimant = await run("loginOrganizer", "", { username: untrusted.username, password }, { cookie: legacyCookie });
    expect(data(claimant.result)).toBeNull();
    const claimantCookie = cookieFrom(claimant.response);
    expect(data((await run("listCircles", "", undefined, { cookie: claimantCookie })).result).circles).toEqual([]);
    expectError((await run("organizer", id, undefined, { cookie: claimantCookie })).result, "UNAUTHORIZED");
    expect(data((await run("participant", id, undefined, guest)).result)).toMatchObject({
      name: "Existing guest", wish: "Existing wish",
    });
    expect(await database().access.count({ where: { circleId: id, role: "organizer" } })).toBe(1);
    expectError((await run("organizer", id, undefined, { cookie })).result, "UNAUTHORIZED");
  });

  it("requires an account and grants only one membership for concurrent acceptance", async () => {
    const { id, cookie } = await circle();
    const token = await issueToken(id, cookie, "One recipient");
    expect(await database().invitation.findUnique({ where: { tokenHash: token } })).toBeNull();
    const anonymous = await run("acceptInvitation", "", { token, name: "Anonymous" });
    expectError(anonymous.result, "UNAUTHORIZED");
    expect(await database().invitation.findUnique({ where: { tokenHash: hashToken(token) } }))
      .toMatchObject({ status: "PENDING" });
    const badName = await run("acceptInvitation", "", { token, name: " " }, { cookie: guestCookies[0] });
    expectError(badName.result, "INVALID_INPUT");

    const attempts = await Promise.all([
      run("acceptInvitation", "", { token, name: "First" }, { cookie: guestCookies[0] }),
      run("acceptInvitation", "", { token, name: "Second" }, { cookie: guestCookies[1] }),
    ]);
    expect(attempts.map(({ response }) => response.status).sort()).toEqual([200, 409]);
    const accepted = attempts.find(({ result }) => result.ok)!;
    const rejected = attempts.find(({ result }) => !result.ok)!;
    expectError(rejected.result, "TOKEN_USED");
    expect(rejected.response.headers.get("set-cookie")).toBeNull();
    expect(data(accepted.result).circleId).toBe(id);
    expect(accepted.response.headers.get("set-cookie")).toBeNull();
    expect(accepted.response.headers.get("cache-control")).toContain("no-store");
    expect(accepted.response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await database().participant.count({ where: { circleId: id, accountId: { not: null } } })).toBe(1);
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
    expectError((await run("acceptInvitation", "", { token, name: "Pending" }, { cookie: guestCookies[2] })).result, "EXPIRED_TOKEN");
    expectError((await run("draw", id, {}, { cookie })).result, "PENDING_INVITATIONS");
    expect(data((await run("revokeInvitation", id, { participantId: expired.participantId }, { cookie })).result)).toBeNull();
    expectError((await run("acceptInvitation", "", { token, name: "Pending" }, { cookie: guestCookies[2] })).result, "INVALID_TOKEN");
    expect(data((await run("organizer", id, undefined, { cookie })).result)).toMatchObject({
      exclusions: [], participants: expect.arrayContaining([expect.objectContaining({ invitationStatus: "REVOKED" })]),
    });
    expect(data((await run("draw", id, {}, { cookie })).result)).toBeNull();
  });

  it("closes pending invitations only when an explicit draw with accepted participants succeeds", async () => {
    const { id, cookie } = await acceptedCircle(["First", "Second"]);
    const token = await issueToken(id, cookie, "Pending");
    const [first, second, pending] = data((await run("organizer", id, undefined, { cookie })).result).participants;
    const impossible = { giverId: first.id, recipientId: second.id };
    const pendingRule = { giverId: first.id, recipientId: pending.id };
    const tokenHash = hashToken(token);
    expect(data((await run("updateExclusions", id, { exclusions: [impossible, pendingRule] }, { cookie })).result)).toBeNull();

    expectError((await run("draw", id, { closePending: true }, { cookie })).result, "NO_MATCH");
    expect(await database().invitation.findUnique({ where: { tokenHash } })).toMatchObject({ status: "PENDING" });
    expect(data((await run("updateExclusions", id, { exclusions: [pendingRule] }, { cookie })).result)).toBeNull();
    expect(data((await run("draw", id, { closePending: true }, { cookie })).result)).toBeNull();

    const view = data((await run("organizer", id, undefined, { cookie })).result);
    expect(view.circle.status).toBe("DRAWN");
    expect(view.exclusions).toEqual([]);
    expect(view.participants).toEqual([first, second, { ...pending, invitationStatus: "REVOKED" }]);
    expect(await database().assignment.count({ where: { circleId: id } })).toBe(2);
    expectError((await run("acceptInvitation", "", { token, name: "Pending" }, { cookie: guestCookies[2] })).result, "INVALID_TOKEN");
  });

  it("scopes each session to its role and circle and rejects expired or revoked sessions", async () => {
    const { id, cookie } = await circle();
    const guest = await legacyParticipant(id, cookie, "First");
    const other = await circle((await account()).cookie);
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
      run("acceptInvitation", "", { token, name: "Third" }, { cookie: guestCookies[2] }),
    ]);
    expect(data(redemption.result).circleId).toBe(id);
    if (!draw.result.ok) {
      expectError(draw.result, "PENDING_INVITATIONS");
      expect(await database().assignment.count({ where: { circleId: id } })).toBe(0);
      expect(data((await run("draw", id, {}, { cookie })).result)).toBeNull();
    }
    expect(await database().assignment.count({ where: { circleId: id } })).toBe(3);
  });

  it("enforces rate limits and accepts requests after their windows expire", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    await database().rateLimit.update({ where: { key: rateKeys[0] }, data: { count: 20, expiresAt } });
    await database().rateLimit.update({ where: { key: rateKeys[1] }, data: { count: 120, expiresAt } });
    expectError((await run("createCircle", "", { title: "Synthetic circle" }, { cookie: ownerCookie })).result, "RATE_LIMITED");
    expectError((await run("acceptInvitation", "", { token: "a".repeat(43), name: "Guest" }, { cookie: guestCookies[0] })).result, "RATE_LIMITED");
    const username = usernames[0];
    const loginKey = hashToken(`login-account:${clientIp}:${username}`);
    await database().rateLimit.create({ data: { key: loginKey, count: 8, expiresAt } });
    expectError((await run("loginOrganizer", "", { username, password })).result, "RATE_LIMITED");
    await database().rateLimit.updateMany({ where: { key: { in: rateKeys } }, data: { expiresAt: new Date(0) } });
    await circle();
    expectError((await run("acceptInvitation", "", { token: "a".repeat(43), name: "Guest" }, { cookie: guestCookies[0] })).result, "INVALID_TOKEN");
    expect(data((await run("loginOrganizer", "", { username, password })).result)).toBeNull();
  });
});
