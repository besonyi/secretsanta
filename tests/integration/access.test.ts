import { withTestDb } from "./helpers/setup";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { checkHealth } from "@/server/health";
import { Client, data, errorCode, setupCircle, signedUp } from "./helpers/api";

withTestDb();

describe("access across circles and roles", () => {
  it("non-members get NOT_FOUND everywhere; members lacking the role get FORBIDDEN", async () => {
    const a = await setupCircle(1);
    const b = await setupCircle(1);
    const outsider = b.organizer.client;
    const member = a.members[0].client;
    const id = a.circleId;
    const pid = a.members[0].participantId;

    for (const r of [
      await outsider.participantView(id),
      await outsider.organizerView(id),
      await outsider.updateCircle(id, { name: "x" }),
      await outsider.deleteCircle(id),
      await outsider.updateMyParticipant(id, { wishlist: "x" }),
      await outsider.updateJoinLink(id, { active: false }),
      await outsider.removeParticipant(id, pid),
      await outsider.restoreLink(id, pid),
      await outsider.addExclusion(id, a.organizer.participantId, pid),
      await outsider.draw(id),
    ]) {
      expect(r.status).toBe(404);
      expect(errorCode(r)).toBe("NOT_FOUND");
    }
    expect(errorCode(await outsider.participantView("does-not-exist"))).toBe("NOT_FOUND");

    for (const r of [
      await member.organizerView(id),
      await member.updateCircle(id, { name: "x" }),
      await member.deleteCircle(id),
      await member.updateJoinLink(id, { replace: true }),
      await member.removeParticipant(id, a.organizer.participantId),
      await member.restoreLink(id, a.organizer.participantId),
      await member.addExclusion(id, a.organizer.participantId, pid),
      await member.draw(id),
    ]) {
      expect(r.status).toBe(403);
      expect(errorCode(r)).toBe("FORBIDDEN");
    }

    const anon = new Client();
    expect((await anon.participantView(id)).status).toBe(401);
    expect(errorCode(await anon.organizerView(id))).toBe("UNAUTHENTICATED");
    expect(errorCode(await anon.draw(id))).toBe("UNAUTHENTICATED");

    // The organizer of circle A cannot reach circle B's participants through A.
    expect(errorCode(await a.organizer.client.addExclusion(id, pid, b.members[0].participantId))).toBe("NOT_FOUND");
    expect(errorCode(await a.organizer.client.removeParticipant(id, b.members[0].participantId))).toBe("NOT_FOUND");
    expect(errorCode(await a.organizer.client.restoreLink(id, b.members[0].participantId))).toBe("NOT_FOUND");
    expect(await db().circle.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Office party", state: "OPEN" });
    expect(await db().participant.count()).toBe(4);
    expect(await db().restoreLink.count()).toBe(0);
  });

  it("lists each account's circles with its role", async () => {
    const a = await setupCircle(1);
    const m = a.members[0];
    const { circleId: own } = data(await m.client.createCircle({ name: "Mine", displayName: "Me", wishlist: "w" }));
    const list = data(await m.client.listCircles());
    expect(list).toHaveLength(2);
    expect(list).toEqual(
      expect.arrayContaining([
        { id: own, name: "Mine", state: "OPEN", isOrganizer: true, displayName: "Me" },
        { id: a.circleId, name: "Office party", state: "OPEN", isOrganizer: false, displayName: m.displayName },
      ]),
    );
  });
});

describe("visibility of assignments and wishlists", () => {
  it("the organizer view never carries wishlists or assignments, before or after the draw", async () => {
    const { circleId, organizer, all, joinToken } = await setupCircle(3);
    const check = async () => {
      const r = await organizer.client.organizerView(circleId);
      const view = data(r);
      for (const m of all) expect(r.raw).not.toContain(m.wishlist);
      expect(r.raw).not.toMatch(/wishlist|assignment|recipientId"\s*:\s*"[^"]+"\s*,\s*"giverId/i);
      expect(Object.keys(view).sort()).toEqual(["circle", "draw", "exclusions", "joinLink", "participants"]);
      expect(view.joinLink).toEqual({ token: joinToken, active: true });
      for (const p of view.participants) {
        expect(Object.keys(p).sort()).toEqual(["displayName", "id", "isOrganizer", "joinedAt", "pendingRestore"]);
      }
      expect(r.headers.get("cache-control")).toBe("no-store");
      return view;
    };
    const open = await check();
    expect(open.draw).toEqual({ canDraw: true, blockers: [] });
    data(await organizer.client.draw(circleId));
    const drawn = await check();
    expect(drawn.draw).toEqual({ canDraw: false, blockers: ["CIRCLE_DRAWN"] });
    expect(drawn.circle.drawnAt).not.toBeNull();
    expect(drawn.exclusions).toEqual([]);
  });

  it("each participant sees only their own data and, once drawn, only their recipient", async () => {
    const { circleId, all, joinToken } = await setupCircle(3);
    for (const m of all) {
      const r = await m.client.participantView(circleId);
      const v = data(r);
      expect(v.assignment).toBeNull();
      expect(v.me.wishlist).toBe(m.wishlist);
      for (const other of all) if (other !== m) expect(r.raw).not.toContain(other.wishlist);
      // The join token is the organizer's to share: never in a participant view, not even the organizer's own.
      expect(r.raw).not.toContain(joinToken);
      expect(v.circle).toEqual({
        id: circleId,
        name: "Office party",
        giftBudget: "≈ 300 MDL",
        state: "OPEN",
        organizerDisplayName: "Organizer",
        participantCount: 4,
        drawnAt: null,
      });
    }

    data(await all[0].client.draw(circleId));
    const rows = await db().assignment.findMany({ where: { circleId } });
    for (const m of all) {
      const r = await m.client.participantView(circleId);
      const v = data(r);
      const mine = rows.find((a) => a.giverId === m.participantId)!;
      const recipient = all.find((x) => x.participantId === mine.recipientId)!;
      expect(v.assignment).toEqual({ recipientDisplayName: recipient.displayName, recipientWishlist: recipient.wishlist });
      expect(r.raw).not.toContain(joinToken);
      expect(v.circle.drawnAt).not.toBeNull();
      for (const other of all) {
        if (other !== m && other !== recipient) expect(r.raw).not.toContain(other.wishlist);
      }
      // No participant IDs of others leak through the participant view.
      for (const other of all) if (other !== m) expect(r.raw).not.toContain(other.participantId);
    }
  });
});

describe("frozen after the draw", () => {
  it("only wishlists (and restore links) change in DRAWN", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    expect(data(await organizer.client.updateCircle(circleId, { name: "Renamed", giftBudget: "" }))).toBeNull();
    expect(await db().circle.findUniqueOrThrow({ where: { id: circleId } })).toMatchObject({ name: "Renamed", giftBudget: null });
    expect(data(await members[0].client.updateMyParticipant(circleId, { displayName: "Renamed member" }))).toBeNull();

    data(await organizer.client.draw(circleId));
    const m = members[0].client;
    expect(errorCode(await organizer.client.updateCircle(circleId, { name: "x" }))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await m.updateMyParticipant(circleId, { displayName: "x" }))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await m.updateMyParticipant(circleId, { displayName: "x", wishlist: "y" }))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await organizer.client.updateJoinLink(circleId, { active: false }))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await organizer.client.removeParticipant(circleId, members[1].participantId))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await organizer.client.addExclusion(circleId, members[0].participantId, members[1].participantId))).toBe(
      "CIRCLE_DRAWN",
    );
    expect(errorCode(await organizer.client.removeExclusion(circleId, members[0].participantId, members[1].participantId))).toBe(
      "CIRCLE_DRAWN",
    );
    expect(data(await m.updateMyParticipant(circleId, { wishlist: "a new wish" }))).toBeNull();
    expect(data(await m.participantView(circleId)).me).toMatchObject({ displayName: "Renamed member", wishlist: "a new wish" });
    expect(data(await organizer.client.restoreLink(circleId, members[1].participantId)).participantId).toBe(members[1].participantId);
  });

  it("the organizer can delete the circle in any state; everything cascades", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    data(await organizer.client.addExclusion(circleId, members[0].participantId, members[1].participantId));
    data(await organizer.client.restoreLink(circleId, members[0].participantId));
    expect(errorCode(await members[0].client.deleteCircle(circleId))).toBe("FORBIDDEN");
    expect(data(await organizer.client.deleteCircle(circleId))).toBeNull();
    for (const n of [
      await db().circle.count(),
      await db().participant.count(),
      await db().restoreLink.count(),
      await db().exclusion.count(),
      await db().assignment.count(),
    ])
      expect(n).toBe(0);
    expect(errorCode(await members[0].client.participantView(circleId))).toBe("NOT_FOUND");

    const drawn = await setupCircle(2);
    data(await drawn.organizer.client.draw(drawn.circleId));
    expect(data(await drawn.organizer.client.deleteCircle(drawn.circleId))).toBeNull();
    expect(await db().assignment.count()).toBe(0);
    expect(await db().account.count()).toBeGreaterThan(0);
  });
});

describe("misc", () => {
  it("circle creation validates input and is rate limited per account", async () => {
    const { client } = await signedUp();
    expect(errorCode(await client.createCircle({ name: "", displayName: "x", wishlist: "y" }))).toBe("VALIDATION");
    for (let i = 0; i < 20; i++) data(await client.createCircle({ name: `C${i}`, displayName: "x", wishlist: "y" }));
    expect(errorCode(await client.createCircle({ name: "one more", displayName: "x", wishlist: "y" }))).toBe("RATE_LIMITED");
  });

  it("health checks the database", async () => {
    // The route adds `await connection()` (request-time only), which needs a Next request scope.
    const r = await checkHealth();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, data: { status: "ok" } });
  });
});
