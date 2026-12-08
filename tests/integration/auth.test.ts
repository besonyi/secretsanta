import { withTestDb } from "./helpers/setup";
import { describe, expect, it } from "vitest";
import { LOCALE_COOKIE } from "@/contracts/santa";
import { db } from "@/server/db";
import { hashToken } from "@/server/tokens";
import { Client, data, errorCode, signedUp, uniqueNick } from "./helpers/api";

withTestDb();

const SESSION = "santa_session";

describe("signup", () => {
  it("creates an account, a hashed session and HttpOnly/locale cookies", async () => {
    const c = new Client();
    const r = await c.signUp("Masha.K", "correct horse battery", "ro");
    expect(r.status).toBe(200);
    expect(data(r)).toMatchObject({ nickname: "Masha.K", locale: "ro" });

    const setCookies = r.headers.getSetCookie();
    const session = setCookies.find((s) => s.startsWith(`${SESSION}=`))!;
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Path=\//);
    const locale = setCookies.find((s) => s.startsWith(`${LOCALE_COOKIE}=`))!;
    expect(locale).toMatch(/=ro;/);
    expect(locale).not.toMatch(/HttpOnly/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");

    const token = c.cookies.get(SESSION)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const sessions = await db().session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).toBe(hashToken(token));
    expect(sessions[0].tokenHash).not.toContain(token);

    const account = await db().account.findFirstOrThrow();
    expect(account.passwordHash).toMatch(/^\$argon2id\$/);
    expect(data(await c.me())).toMatchObject({ nickname: "Masha.K" });
  });

  it("rejects nicknames that differ only in case (Latin and Cyrillic)", async () => {
    expect(data(await new Client().signUp("Masha"))).toBeTruthy();
    for (const n of ["masha", "MASHA", "mAsHa"]) expect(errorCode(await new Client().signUp(n))).toBe("NICKNAME_TAKEN");

    expect(data(await new Client().signUp("Маша_Ș"))).toBeTruthy();
    expect(errorCode(await new Client().signUp("маша_ș"))).toBe("NICKNAME_TAKEN");
    expect(await db().account.count()).toBe(2);
  });

  it("validates nickname and password", async () => {
    const r = await new Client().signUp("a b", "short");
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    if (!r.body.ok) expect(r.body.error.fields).toEqual(expect.arrayContaining(["nickname", "password"]));
    expect(errorCode(await new Client().call((await import("@/app/api/auth/signup/route")).POST, "POST", { rawBody: "{nope" }))).toBe(
      "VALIDATION",
    );
  });

  it("is rate limited per IP", async () => {
    const ip = "198.51.100.7";
    for (let i = 0; i < 10; i++) expect((await new Client(ip).signUp(uniqueNick("rl"))).status).toBe(200);
    expect(errorCode(await new Client(ip).signUp(uniqueNick("rl")))).toBe("RATE_LIMITED");
  });

  it("can't be bypassed by spoofing entries at the front of x-forwarded-for", async () => {
    const real = "198.51.100.8";
    // The client controls everything before the entry Render's proxy appends.
    for (let i = 0; i < 10; i++) expect((await new Client(`10.9.9.${i}, ${real}`).signUp(uniqueNick("sp"))).status).toBe(200);
    expect(errorCode(await new Client(`10.9.9.99, ${real}`).signUp(uniqueNick("sp")))).toBe("RATE_LIMITED");
  });
});

describe("signin", () => {
  it("signs in case-insensitively; wrong password and unknown nickname give the same error", async () => {
    const { nickname } = await signedUp("Login");
    const c = new Client();
    expect(data(await c.signIn(nickname.toUpperCase()))).toMatchObject({ nickname });
    expect(c.cookies.get(SESSION)).toBeTruthy();

    const wrong = await new Client().signIn(nickname, "wrong password!");
    const unknown = await new Client().signIn("nobody_here", "wrong password!");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual({ ok: false, error: { code: "INVALID_CREDENTIALS" } });
    expect(unknown.body).toEqual(wrong.body);
  });

  it("is rate limited per nickname, even with the right password afterwards", async () => {
    const { nickname } = await signedUp("Target");
    for (let i = 0; i < 10; i++) {
      // A fresh IP each time: only the per-nickname limit applies.
      expect(errorCode(await new Client().signIn(nickname, "wrong password!"))).toBe("INVALID_CREDENTIALS");
    }
    expect(errorCode(await new Client().signIn(nickname))).toBe("RATE_LIMITED");
    expect(errorCode(await new Client().signIn(nickname.toLowerCase()))).toBe("RATE_LIMITED");
  });

  it("is rate limited per IP across nicknames", async () => {
    const ip = "203.0.113.9";
    for (let i = 0; i < 30; i++) {
      expect(errorCode(await new Client(ip).signIn(`ghost_${i}`, "wrong password!"))).toBe("INVALID_CREDENTIALS");
    }
    expect(errorCode(await new Client(ip).signIn("ghost_x", "wrong password!"))).toBe("RATE_LIMITED");
  });
});

describe("sessions", () => {
  it("signout revokes the session server-side", async () => {
    const { client } = await signedUp();
    const token = client.cookies.get(SESSION)!;
    expect(data(await client.signOut())).toBeNull();
    expect(client.cookies.has(SESSION)).toBe(false);

    const session = await db().session.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    expect(session.revokedAt).not.toBeNull();

    // Replaying the old cookie no longer authenticates.
    const replay = new Client();
    replay.cookies.set(SESSION, token);
    expect(data(await replay.me())).toBeNull();
    expect(errorCode(await replay.listCircles())).toBe("UNAUTHENTICATED");
  });

  it("expired sessions are rejected", async () => {
    const { client } = await signedUp();
    await db().session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(data(await client.me())).toBeNull();
    const r = await client.listCircles();
    expect(r.status).toBe(401);
    expect(errorCode(r)).toBe("UNAUTHENTICATED");
  });

  it("renews expiry on use at most once a day", async () => {
    const { client } = await signedUp();
    const before = await db().session.findFirstOrThrow();

    // Used again right away: no write, no new cookie.
    const r1 = await client.me();
    expect(r1.headers.getSetCookie()).toHaveLength(0);
    expect((await db().session.findFirstOrThrow()).expiresAt.getTime()).toBe(before.expiresAt.getTime());

    // Last used two days ago with 10 days left: renewed to 90 days and the cookie is re-sent.
    await db().session.update({
      where: { id: before.id },
      data: { lastUsedAt: new Date(Date.now() - 2 * 86_400_000), expiresAt: new Date(Date.now() + 10 * 86_400_000) },
    });
    const r2 = await client.me();
    expect(r2.headers.getSetCookie().some((c) => c.startsWith(`${SESSION}=`))).toBe(true);
    const after = await db().session.findFirstOrThrow();
    expect(after.expiresAt.getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
  });

  it("unknown or garbage cookies are anonymous", async () => {
    const c = new Client();
    c.cookies.set(SESSION, "garbage");
    expect(data(await c.me())).toBeNull();
  });
});

describe("me", () => {
  it("updates the account locale and mirrors it in the locale cookie", async () => {
    const { client } = await signedUp();
    const r = await client.updateMe("ru");
    expect(data(r)).toMatchObject({ locale: "ru" });
    expect(client.cookies.get(LOCALE_COOKIE)).toBe("ru");
    expect(errorCode(await client.updateMe("de"))).toBe("VALIDATION");
    expect(errorCode(await new Client().updateMe("ru"))).toBe("UNAUTHENTICATED");
  });
});

describe("CSRF", () => {
  it("rejects mutating requests without a matching Origin", async () => {
    const c = new Client();
    const nick = uniqueNick();
    const signupRoute = await import("@/app/api/auth/signup/route");
    const body = { nickname: nick, password: "correct horse battery", locale: "en" };

    const missing = await c.call(signupRoute.POST, "POST", { body, origin: null });
    expect(missing.status).toBe(403);
    expect(errorCode(missing)).toBe("CSRF");
    expect(errorCode(await c.call(signupRoute.POST, "POST", { body, origin: "https://evil.example" }))).toBe("CSRF");
    expect(errorCode(await c.call(signupRoute.POST, "POST", { body, origin: "http://localhost:3000.evil.example" }))).toBe("CSRF");
    expect(await db().account.count()).toBe(0);

    // A signed-in user's mutation from a foreign origin is refused too, even with a valid cookie.
    const { client } = await signedUp();
    const circlesRoute = await import("@/app/api/circles/route");
    const r = await client.call(circlesRoute.POST, "POST", {
      body: { name: "x", displayName: "x", wishlist: "x" },
      origin: "https://evil.example",
    });
    expect(errorCode(r)).toBe("CSRF");
    expect(await db().circle.count()).toBe(0);

    // Reads do not need an Origin.
    expect((await client.call(circlesRoute.GET, "GET", { origin: null })).status).toBe(200);
  });
});
