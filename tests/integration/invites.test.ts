import { withTestDb } from "./helpers/setup";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { hashToken } from "@/server/tokens";
import { Client, data, errorCode, setupCircle, signedUp } from "./helpers/api";

withTestDb();

describe("issue and preview", () => {
  it("returns the token once and stores only its hash; preview needs no auth and never consumes", async () => {
    const { circleId, organizer } = await setupCircle(0);
    const issued = data(await organizer.client.issueInvite(circleId, "Masha from work"));
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const rows = await db().invite.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(issued.token));
    expect(JSON.stringify(rows)).not.toContain(issued.token);
    const exp = new Date(issued.expiresAt).getTime();
    expect(exp).toBeGreaterThan(Date.now() + 13.9 * 86_400_000);
    expect(exp).toBeLessThan(Date.now() + 14.1 * 86_400_000);

    const anon = new Client();
    for (let i = 0; i < 3; i++) {
      const p = await anon.previewInvite(issued.token);
      expect(data(p)).toEqual({
        kind: "JOIN",
        circleName: "Office party",
        organizerDisplayName: "Organizer",
        giftBudget: "≈ 300 MDL",
        state: "OPEN",
        current: null,
      });
      expect(p.headers.get("cache-control")).toBe("no-store");
      expect(p.headers.get("referrer-policy")).toBe("no-referrer");
    }
    expect((await db().invite.findFirstOrThrow()).usedAt).toBeNull();
    // The label is the organizer's private note: never in a preview.
    expect((await anon.previewInvite(issued.token)).raw).not.toContain("Masha from work");

    expect(errorCode(await anon.previewInvite("A".repeat(43)))).toBe("INVITE_INVALID");
    expect(errorCode(await anon.previewInvite("short"))).toBe("VALIDATION");
  });

  it("only the organizer of an OPEN circle can issue", async () => {
    const { circleId, members } = await setupCircle(1);
    expect(errorCode(await members[0].client.issueInvite(circleId, "x"))).toBe("FORBIDDEN");
    const stranger = await signedUp();
    expect(errorCode(await stranger.client.issueInvite(circleId, "x"))).toBe("NOT_FOUND");
    expect(errorCode(await new Client().issueInvite(circleId, "x"))).toBe("UNAUTHENTICATED");
  });
});

describe("accept", () => {
  it("joins the circle once; the invite is single-use", async () => {
    const { circleId, organizer } = await setupCircle(0);
    const issued = data(await organizer.client.issueInvite(circleId, "Friend"));
    const a = await signedUp();
    expect(errorCode(await new Client().acceptInvite(issued.token, "A", "socks"))).toBe("UNAUTHENTICATED");

    expect(data(await a.client.acceptInvite(issued.token, "Alice", "socks"))).toEqual({ circleId });
    const p = await db().participant.findUniqueOrThrow({ where: { id: issued.participantId } });
    expect(p).toMatchObject({ status: "JOINED", accountId: a.accountId, displayName: "Alice", wishlist: "socks", inviteLabel: "Friend" });
    expect((await db().invite.findFirstOrThrow()).usedAt).not.toBeNull();
    expect(data(await a.client.listCircles())).toEqual([
      { id: circleId, name: "Office party", state: "OPEN", isOrganizer: false, displayName: "Alice" },
    ]);

    const b = await signedUp();
    expect(errorCode(await b.client.acceptInvite(issued.token, "Bob", "books"))).toBe("INVITE_USED");
    expect(errorCode(await b.client.previewInvite(issued.token))).toBe("INVITE_USED");
    expect(errorCode(await b.client.participantView(circleId))).toBe("NOT_FOUND");
  });

  it("rejects an expired invite", async () => {
    const { circleId, organizer } = await setupCircle(0);
    const issued = data(await organizer.client.issueInvite(circleId, "Late"));
    await db().invite.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const a = await signedUp();
    const r = await a.client.acceptInvite(issued.token, "A", "w");
    expect(r.status).toBe(410);
    expect(errorCode(r)).toBe("INVITE_EXPIRED");
    expect(errorCode(await a.client.previewInvite(issued.token))).toBe("INVITE_EXPIRED");
    const view = data(await organizer.client.organizerView(circleId));
    expect(view.participants.find((p) => p.id === issued.participantId)?.pendingInvite?.expired).toBe(true);
  });

  it("rejects an account that already holds a place in the circle", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const issued = data(await organizer.client.issueInvite(circleId, "Spare"));
    expect(errorCode(await organizer.client.acceptInvite(issued.token, "Me again", "w"))).toBe("ALREADY_IN_CIRCLE");
    expect(errorCode(await members[0].client.acceptInvite(issued.token, "Me again", "w"))).toBe("ALREADY_IN_CIRCLE");
    // Nothing was spent: someone new can still take it.
    expect((await db().invite.findFirstOrThrow({ where: { participantId: issued.participantId } })).usedAt).toBeNull();
    const c = await signedUp();
    expect(data(await c.client.acceptInvite(issued.token, "Carol", "w"))).toEqual({ circleId });
  });

  it("validates displayName and wishlist", async () => {
    const { circleId, organizer } = await setupCircle(0);
    const issued = data(await organizer.client.issueInvite(circleId, "x"));
    const a = await signedUp();
    const r = await a.client.acceptInvite(issued.token, "  ", "");
    expect(errorCode(r)).toBe("VALIDATION");
    if (!r.body.ok) expect(r.body.error.fields).toEqual(expect.arrayContaining(["displayName", "wishlist"]));
  });
});

describe("label, revoke", () => {
  it("label edits and revocation apply only to INVITED participants in an OPEN circle", async () => {
    const { circleId, organizer, members, pending } = await setupCircle(1, 2);
    const [p0, p1] = pending;
    expect(data(await organizer.client.updateInviteLabel(circleId, p0.participantId, "Renamed"))).toBeNull();
    expect((await db().participant.findUniqueOrThrow({ where: { id: p0.participantId } })).inviteLabel).toBe("Renamed");
    expect(errorCode(await organizer.client.updateInviteLabel(circleId, members[0].participantId, "x"))).toBe("PARTICIPANT_NOT_INVITED");
    expect(errorCode(await organizer.client.revokeInvite(circleId, members[0].participantId))).toBe("PARTICIPANT_NOT_INVITED");
    expect(errorCode(await members[0].client.revokeInvite(circleId, p0.participantId))).toBe("FORBIDDEN");

    // Revoking removes the participant, its invite and its exclusions; the link dies.
    data(await organizer.client.addExclusion(circleId, p0.participantId, members[0].participantId, true));
    expect(await db().exclusion.count()).toBe(2);
    expect(data(await organizer.client.revokeInvite(circleId, p0.participantId))).toBeNull();
    expect(await db().participant.findUnique({ where: { id: p0.participantId } })).toBeNull();
    expect(await db().exclusion.count()).toBe(0);
    const a = await signedUp();
    expect(errorCode(await a.client.acceptInvite(p0.token, "A", "w"))).toBe("INVITE_INVALID");
    expect(errorCode(await organizer.client.revokeInvite(circleId, p0.participantId))).toBe("NOT_FOUND");

    // A participant of another circle is NOT_FOUND here.
    const other = await setupCircle(0, 1);
    expect(errorCode(await organizer.client.revokeInvite(circleId, other.pending[0].participantId))).toBe("NOT_FOUND");
    expect(await db().participant.count({ where: { id: other.pending[0].participantId } })).toBe(1);
    expect(p1).toBeTruthy();
  });
});

describe("reissue", () => {
  it("reissuing an INVITED place supersedes the earlier link (OPEN only)", async () => {
    const { circleId, organizer, pending } = await setupCircle(0, 1);
    const old = pending[0];
    const fresh = data(await organizer.client.reissueInvite(circleId, old.participantId));
    expect(fresh.participantId).toBe(old.participantId);
    const a = await signedUp();
    expect(errorCode(await a.client.previewInvite(old.token))).toBe("INVITE_INVALID");
    expect(errorCode(await a.client.acceptInvite(old.token, "A", "w"))).toBe("INVITE_INVALID");
    expect(data(await a.client.previewInvite(fresh.token)).kind).toBe("JOIN");
    expect(data(await a.client.acceptInvite(fresh.token, "A", "w"))).toEqual({ circleId });
  });

  it("the organizer cannot reissue their own place; members cannot reissue", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const r = await organizer.client.reissueInvite(circleId, organizer.participantId);
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("CANNOT_REISSUE_SELF");
    expect(errorCode(await members[0].client.reissueInvite(circleId, organizer.participantId))).toBe("FORBIDDEN");
  });

  it("before the draw: a new account takes over a JOINED place and the old account loses the circle", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    const victim = members[0];
    const issued = data(await organizer.client.reissueInvite(circleId, victim.participantId));

    const preview = data(await new Client().previewInvite(issued.token));
    expect(preview.kind).toBe("REISSUE");
    expect(preview.current).toEqual({ displayName: victim.displayName, wishlist: victim.wishlist });
    // The old account keeps access until the new invite is accepted.
    expect(data(await victim.client.participantView(circleId)).me.participantId).toBe(victim.participantId);

    const heir = await signedUp("heir");
    expect(data(await heir.client.acceptInvite(issued.token, "New Name", "new wishlist"))).toEqual({ circleId });

    const view = data(await heir.client.participantView(circleId));
    expect(view.me).toMatchObject({ participantId: victim.participantId, displayName: "New Name", wishlist: "new wishlist" });
    expect(errorCode(await victim.client.participantView(circleId))).toBe("NOT_FOUND");
    expect(errorCode(await victim.client.updateMyParticipant(circleId, { wishlist: "hijack" }))).toBe("NOT_FOUND");
    expect(data(await victim.client.listCircles())).toEqual([]);
    expect(errorCode(await heir.client.acceptInvite(issued.token, "x", "y"))).toBe("INVITE_USED");
  });

  it("after the draw: the place moves with its assignment; its giver sees the new wishlist", async () => {
    const { circleId, organizer, members, all } = await setupCircle(3);
    data(await organizer.client.draw(circleId));
    const victim = members[1];
    const before = data(await victim.client.participantView(circleId)).assignment;
    expect(before).not.toBeNull();

    // Reissue of an INVITED place would need OPEN; of a JOINED place it works in DRAWN.
    const issued = data(await organizer.client.reissueInvite(circleId, victim.participantId));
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
});
