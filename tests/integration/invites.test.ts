import { withTestDb } from "./helpers/setup";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { hashToken } from "@/server/tokens";
import { Client, data, errorCode, joinWith, setupCircle, signedUp } from "./helpers/api";

withTestDb();

describe("join link", () => {
  it("exists from creation, is stored as is, and only the organizer sees it", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(0);
    expect(joinToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await db().circle.findUniqueOrThrow({ where: { id: circleId } })).toMatchObject({
      joinLinkToken: joinToken,
      joinLinkActive: true,
    });
    expect(data(await organizer.client.organizerView(circleId)).joinLink).toEqual({ token: joinToken, active: true });
    // Every circle gets its own token.
    const other = await setupCircle(0);
    expect(other.joinToken).not.toBe(joinToken);
  });

  it("preview needs no auth, changes nothing and describes the circle", async () => {
    const { circleId, joinToken } = await setupCircle(1);
    const anon = new Client();
    for (let i = 0; i < 3; i++) {
      const p = await anon.previewInvite(joinToken);
      expect(data(p)).toEqual({
        kind: "JOIN",
        circleName: "Office party",
        organizerDisplayName: "Organizer",
        giftBudget: "≈ 300 MDL",
        state: "OPEN",
        participantCount: 2,
        joiningPaused: false,
        current: null,
      });
      expect(p.headers.get("cache-control")).toBe("no-store");
      expect(p.headers.get("referrer-policy")).toBe("no-referrer");
      expect(p.raw).not.toContain("WISH-");
    }
    expect(await db().participant.count({ where: { circleId } })).toBe(2);

    expect(errorCode(await anon.previewInvite("A".repeat(43)))).toBe("INVITE_INVALID");
    expect(errorCode(await anon.previewInvite("short"))).toBe("VALIDATION");
  });

  it("many accounts can join with the same link; each lands in the circle once", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(0);
    expect(errorCode(await new Client().acceptInvite(joinToken, "A", "socks"))).toBe("UNAUTHENTICATED");

    const joiners = [];
    for (let i = 0; i < 4; i++) joiners.push(await joinWith(joinToken, i));
    const rows = await db().participant.findMany({ where: { circleId, isOrganizer: false } });
    expect(rows).toHaveLength(4);
    for (const j of joiners) {
      expect(rows.find((r) => r.accountId === j.accountId)).toMatchObject({ displayName: j.displayName, wishlist: j.wishlist });
      expect(data(await j.client.listCircles())).toEqual([
        { id: circleId, name: "Office party", state: "OPEN", isOrganizer: false, displayName: j.displayName },
      ]);
    }

    const view = data(await organizer.client.organizerView(circleId));
    expect(view.participants).toHaveLength(5);
    expect(view.participants[0]).toMatchObject({ id: organizer.participantId, isOrganizer: true, displayName: "Organizer" });
    for (const p of view.participants) {
      expect(Number.isNaN(Date.parse(p.joinedAt))).toBe(false);
      expect(p.pendingRestore).toBeNull();
    }
    expect(view.participants.slice(1).map((p) => p.displayName)).toEqual(["Member 0", "Member 1", "Member 2", "Member 3"]);
  });

  it("the same account cannot join twice (the organizer included)", async () => {
    const { circleId, organizer, members, joinToken } = await setupCircle(1);
    expect(errorCode(await members[0].client.acceptInvite(joinToken, "Again", "w"))).toBe("ALREADY_IN_CIRCLE");
    expect(errorCode(await organizer.client.acceptInvite(joinToken, "Again", "w"))).toBe("ALREADY_IN_CIRCLE");
    expect(await db().participant.count({ where: { circleId } })).toBe(2);
  });

  it("validates displayName and wishlist", async () => {
    const { joinToken } = await setupCircle(0);
    const a = await signedUp();
    const r = await a.client.acceptInvite(joinToken, "  ", "");
    expect(errorCode(r)).toBe("VALIDATION");
    if (!r.body.ok) expect(r.body.error.fields).toEqual(expect.arrayContaining(["displayName", "wishlist"]));
  });

  it("paused: preview still works, joining is refused until resumed", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(1);
    expect(data(await organizer.client.updateJoinLink(circleId, { active: false }))).toEqual({ token: joinToken, active: false });
    expect(data(await organizer.client.organizerView(circleId)).joinLink).toEqual({ token: joinToken, active: false });

    expect(data(await new Client().previewInvite(joinToken))).toMatchObject({ kind: "JOIN", state: "OPEN", participantCount: 2, joiningPaused: true });
    const a = await signedUp();
    const r = await a.client.acceptInvite(joinToken, "A", "w");
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("JOINING_PAUSED");
    expect(await db().participant.count({ where: { circleId } })).toBe(2);

    expect(data(await organizer.client.updateJoinLink(circleId, { active: true }))).toEqual({ token: joinToken, active: true });
    expect(data(await a.client.acceptInvite(joinToken, "A", "w"))).toEqual({ circleId });
    expect(data(await new Client().previewInvite(joinToken))).toMatchObject({ joiningPaused: false });
  });

  it("replaced: the old token is dead at once, the new one works; pause and replace combine", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(1);
    const fresh = data(await organizer.client.updateJoinLink(circleId, { replace: true }));
    expect(fresh.active).toBe(true);
    expect(fresh.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fresh.token).not.toBe(joinToken);

    const a = await signedUp();
    expect(errorCode(await a.client.previewInvite(joinToken))).toBe("INVITE_INVALID");
    expect(errorCode(await a.client.acceptInvite(joinToken, "A", "w"))).toBe("INVITE_INVALID");
    expect(data(await a.client.acceptInvite(fresh.token, "A", "w"))).toEqual({ circleId });

    const both = data(await organizer.client.updateJoinLink(circleId, { replace: true, active: false }));
    expect(both.active).toBe(false);
    expect(both.token).not.toBe(fresh.token);
    const b = await signedUp();
    expect(errorCode(await b.client.acceptInvite(fresh.token, "B", "w"))).toBe("INVITE_INVALID");
    expect(errorCode(await b.client.acceptInvite(both.token, "B", "w"))).toBe("JOINING_PAUSED");
  });

  it("after the draw: preview says DRAWN, joining gives CIRCLE_DRAWN, the link cannot change", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(2);
    data(await organizer.client.draw(circleId));
    expect(data(await new Client().previewInvite(joinToken))).toMatchObject({ kind: "JOIN", state: "DRAWN", participantCount: 3 });
    const a = await signedUp();
    expect(errorCode(await a.client.acceptInvite(joinToken, "A", "w"))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await organizer.client.updateJoinLink(circleId, { active: false }))).toBe("CIRCLE_DRAWN");
    expect(errorCode(await organizer.client.updateJoinLink(circleId, { replace: true }))).toBe("CIRCLE_DRAWN");
    expect(await db().participant.count({ where: { circleId } })).toBe(3);
    expect(data(await organizer.client.organizerView(circleId)).joinLink).toEqual({ token: joinToken, active: true });
  });

  it("only the organizer can change the link; the request is validated and rate limited", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    expect(errorCode(await members[0].client.updateJoinLink(circleId, { active: false }))).toBe("FORBIDDEN");
    expect(errorCode(await (await signedUp()).client.updateJoinLink(circleId, { active: false }))).toBe("NOT_FOUND");
    expect(errorCode(await new Client().updateJoinLink(circleId, { active: false }))).toBe("UNAUTHENTICATED");
    expect(errorCode(await organizer.client.updateJoinLink(circleId, {}))).toBe("VALIDATION");
    expect(errorCode(await organizer.client.updateJoinLink(circleId, { replace: false } as never))).toBe("VALIDATION");
    expect(await db().circle.findUniqueOrThrow({ where: { id: circleId } })).toMatchObject({ joinLinkActive: true });

    for (let i = 0; i < 30; i++) data(await organizer.client.updateJoinLink(circleId, { active: i % 2 === 0 }));
    expect(errorCode(await organizer.client.updateJoinLink(circleId, { active: true }))).toBe("RATE_LIMITED");
  });
});

describe("removing a participant", () => {
  it("before the draw: the participant, their exclusions and restore links go; their account loses the circle", async () => {
    const { circleId, organizer, members } = await setupCircle(3);
    const [gone, stay] = members;
    data(await organizer.client.addExclusion(circleId, gone.participantId, stay.participantId, true));
    data(await organizer.client.addExclusion(circleId, organizer.participantId, stay.participantId, false));
    const link = data(await organizer.client.restoreLink(circleId, gone.participantId));

    expect(data(await organizer.client.removeParticipant(circleId, gone.participantId))).toBeNull();
    expect(await db().participant.findUnique({ where: { id: gone.participantId } })).toBeNull();
    expect(await db().exclusion.findMany({ where: { circleId }, select: { giverId: true, recipientId: true } })).toEqual([
      { giverId: organizer.participantId, recipientId: stay.participantId },
    ]);
    expect(await db().restoreLink.count()).toBe(0);
    expect(errorCode(await new Client().previewInvite(link.token))).toBe("INVITE_INVALID");

    expect(errorCode(await gone.client.participantView(circleId))).toBe("NOT_FOUND");
    expect(errorCode(await gone.client.updateMyParticipant(circleId, { wishlist: "x" }))).toBe("NOT_FOUND");
    expect(data(await gone.client.listCircles())).toEqual([]);
    expect(data(await organizer.client.organizerView(circleId)).participants.map((p) => p.id)).not.toContain(gone.participantId);
    // A second removal finds nothing.
    expect(errorCode(await organizer.client.removeParticipant(circleId, gone.participantId))).toBe("NOT_FOUND");
  });

  it("refuses self, non-organizers, other circles' participants and DRAWN circles", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    const self = await organizer.client.removeParticipant(circleId, organizer.participantId);
    expect(self.status).toBe(409);
    expect(errorCode(self)).toBe("CANNOT_TARGET_SELF");
    expect(errorCode(await members[0].client.removeParticipant(circleId, members[1].participantId))).toBe("FORBIDDEN");
    expect(errorCode(await members[0].client.removeParticipant(circleId, members[0].participantId))).toBe("FORBIDDEN");

    const other = await setupCircle(1);
    expect(errorCode(await organizer.client.removeParticipant(circleId, other.members[0].participantId))).toBe("NOT_FOUND");
    expect(await db().participant.count({ where: { id: other.members[0].participantId } })).toBe(1);
    expect(errorCode(await organizer.client.removeParticipant(circleId, "nope"))).toBe("NOT_FOUND");

    data(await organizer.client.draw(circleId));
    expect(errorCode(await organizer.client.removeParticipant(circleId, members[0].participantId))).toBe("CIRCLE_DRAWN");
    expect(await db().participant.count({ where: { circleId } })).toBe(3);
  });
});

describe("restore links", () => {
  it("returns the token once and stores only its hash; preview prefills and changes nothing", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const victim = members[0];
    const issued = data(await organizer.client.restoreLink(circleId, victim.participantId));
    expect(issued.participantId).toBe(victim.participantId);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await db().restoreLink.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(issued.token));
    expect(JSON.stringify(rows)).not.toContain(issued.token);
    const exp = new Date(issued.expiresAt).getTime();
    expect(exp).toBeGreaterThan(Date.now() + 13.9 * 86_400_000);
    expect(exp).toBeLessThan(Date.now() + 14.1 * 86_400_000);

    const anon = new Client();
    for (let i = 0; i < 2; i++) {
      expect(data(await anon.previewInvite(issued.token))).toEqual({
        kind: "RESTORE",
        circleName: "Office party",
        organizerDisplayName: "Organizer",
        giftBudget: "≈ 300 MDL",
        state: "OPEN",
        participantCount: 2,
        joiningPaused: false,
        current: { displayName: victim.displayName, wishlist: victim.wishlist },
      });
    }
    expect((await db().restoreLink.findFirstOrThrow()).usedAt).toBeNull();
    const view = data(await organizer.client.organizerView(circleId));
    expect(view.participants.find((p) => p.id === victim.participantId)?.pendingRestore).toEqual({
      expiresAt: issued.expiresAt,
      expired: false,
    });
  });

  it("only the organizer makes them, never for their own place", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const r = await organizer.client.restoreLink(circleId, organizer.participantId);
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("CANNOT_TARGET_SELF");
    expect(errorCode(await members[0].client.restoreLink(circleId, organizer.participantId))).toBe("FORBIDDEN");
    expect(errorCode(await members[0].client.restoreLink(circleId, members[0].participantId))).toBe("FORBIDDEN");
    const other = await setupCircle(1);
    expect(errorCode(await organizer.client.restoreLink(circleId, other.members[0].participantId))).toBe("NOT_FOUND");
    expect(await db().restoreLink.count()).toBe(0);
  });

  it("before the draw: a new account takes over the place; the old account loses the circle; single use", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    const victim = members[0];
    const issued = data(await organizer.client.restoreLink(circleId, victim.participantId));
    // The old account keeps access until the link is accepted.
    expect(data(await victim.client.participantView(circleId)).me.participantId).toBe(victim.participantId);

    const heir = await signedUp("heir");
    expect(data(await heir.client.acceptInvite(issued.token, "New Name", "new wishlist"))).toEqual({ circleId });
    const view = data(await heir.client.participantView(circleId));
    expect(view.me).toMatchObject({ participantId: victim.participantId, displayName: "New Name", wishlist: "new wishlist" });
    expect(errorCode(await victim.client.participantView(circleId))).toBe("NOT_FOUND");
    expect(errorCode(await victim.client.updateMyParticipant(circleId, { wishlist: "hijack" }))).toBe("NOT_FOUND");
    expect(data(await victim.client.listCircles())).toEqual([]);
    expect(await db().participant.count({ where: { circleId } })).toBe(3);

    const r = await heir.client.acceptInvite(issued.token, "x", "y");
    expect(r.status).toBe(410);
    expect(errorCode(r)).toBe("INVITE_USED");
    const late = await signedUp();
    expect(errorCode(await late.client.acceptInvite(issued.token, "x", "y"))).toBe("INVITE_USED");
    expect(errorCode(await late.client.previewInvite(issued.token))).toBe("INVITE_USED");
    expect(data(await organizer.client.organizerView(circleId)).participants.find((p) => p.id === victim.participantId)?.pendingRestore).toBeNull();
  });

  it("after the draw: the place moves with its assignment; its giver sees the new wishlist", async () => {
    const { circleId, organizer, members, all } = await setupCircle(3);
    data(await organizer.client.draw(circleId));
    const victim = members[1];
    const before = data(await victim.client.participantView(circleId)).assignment;
    expect(before).not.toBeNull();

    const issued = data(await organizer.client.restoreLink(circleId, victim.participantId));
    expect(data(await new Client().previewInvite(issued.token))).toMatchObject({ kind: "RESTORE", state: "DRAWN" });
    const heir = await signedUp("heir");
    data(await heir.client.acceptInvite(issued.token, "Heir", "heir wishlist"));

    const after = data(await heir.client.participantView(circleId));
    expect(after.circle.state).toBe("DRAWN");
    expect(after.assignment).toEqual(before);
    expect(errorCode(await victim.client.participantView(circleId))).toBe("NOT_FOUND");

    const giverRow = await db().assignment.findFirstOrThrow({ where: { circleId, recipientId: victim.participantId } });
    const giver = all.find((m) => m.participantId === giverRow.giverId)!;
    expect(data(await giver.client.participantView(circleId)).assignment).toEqual({
      recipientDisplayName: "Heir",
      recipientWishlist: "heir wishlist",
    });
    expect(await db().assignment.count({ where: { circleId } })).toBe(4);
  });

  it("expires after RESTORE_TTL_DAYS", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const issued = data(await organizer.client.restoreLink(circleId, members[0].participantId));
    await db().restoreLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const a = await signedUp();
    const r = await a.client.acceptInvite(issued.token, "A", "w");
    expect(r.status).toBe(410);
    expect(errorCode(r)).toBe("INVITE_EXPIRED");
    expect(errorCode(await a.client.previewInvite(issued.token))).toBe("INVITE_EXPIRED");
    const view = data(await organizer.client.organizerView(circleId));
    expect(view.participants.find((p) => p.id === members[0].participantId)?.pendingRestore?.expired).toBe(true);
    expect((await db().participant.findUniqueOrThrow({ where: { id: members[0].participantId } })).accountId).toBe(members[0].accountId);
  });

  it("a new link supersedes the previous one", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const old = data(await organizer.client.restoreLink(circleId, members[0].participantId));
    const fresh = data(await organizer.client.restoreLink(circleId, members[0].participantId));
    const a = await signedUp();
    expect(errorCode(await a.client.previewInvite(old.token))).toBe("INVITE_INVALID");
    expect(errorCode(await a.client.acceptInvite(old.token, "A", "w"))).toBe("INVITE_INVALID");
    expect(data(await a.client.previewInvite(fresh.token)).kind).toBe("RESTORE");
    expect(data(await a.client.acceptInvite(fresh.token, "A", "w"))).toEqual({ circleId });
  });

  it("an account already in the circle cannot accept, and nothing is spent", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    const issued = data(await organizer.client.restoreLink(circleId, members[0].participantId));
    expect(errorCode(await members[1].client.acceptInvite(issued.token, "x", "y"))).toBe("ALREADY_IN_CIRCLE");
    expect(errorCode(await organizer.client.acceptInvite(issued.token, "x", "y"))).toBe("ALREADY_IN_CIRCLE");
    expect(errorCode(await members[0].client.acceptInvite(issued.token, "x", "y"))).toBe("ALREADY_IN_CIRCLE");
    expect((await db().restoreLink.findFirstOrThrow()).usedAt).toBeNull();
    const heir = await signedUp();
    expect(data(await heir.client.acceptInvite(issued.token, "Heir", "w"))).toEqual({ circleId });
  });
});

describe("rate limits", () => {
  it("preview is limited per IP and accept per account", async () => {
    const { joinToken } = await setupCircle(0);
    const anon = new Client();
    for (let i = 0; i < 60; i++) expect((await anon.previewInvite(joinToken)).status).toBe(200);
    expect(errorCode(await anon.previewInvite(joinToken))).toBe("RATE_LIMITED");

    const a = await signedUp();
    for (let i = 0; i < 20; i++) await a.client.acceptInvite("B".repeat(43), "A", "w");
    expect(errorCode(await a.client.acceptInvite(joinToken, "A", "w"))).toBe("RATE_LIMITED");
  });
});
