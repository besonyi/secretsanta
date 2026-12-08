import { withTestDb } from "./helpers/setup";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { runDraw } from "@/server/draw";
import { seededRandom } from "@/server/draw-adapter";
import { data, errorCode, setupCircle, signedUp } from "./helpers/api";

withTestDb();

async function assignments(circleId: string) {
  return db().assignment.findMany({ where: { circleId }, select: { giverId: true, recipientId: true }, orderBy: { giverId: "asc" } });
}

async function expectValidDraw(circleId: string) {
  const rows = await assignments(circleId);
  const joined = await db().participant.findMany({ where: { circleId }, select: { id: true, status: true } });
  const exclusions = await db().exclusion.findMany({ where: { circleId } });
  expect(joined.every((p) => p.status === "JOINED")).toBe(true);
  expect(rows).toHaveLength(joined.length);
  expect(new Set(rows.map((r) => r.giverId)).size).toBe(joined.length);
  expect(new Set(rows.map((r) => r.recipientId)).size).toBe(joined.length);
  for (const r of rows) {
    expect(r.giverId).not.toBe(r.recipientId);
    expect(exclusions.some((e) => e.giverId === r.giverId && e.recipientId === r.recipientId)).toBe(false);
  }
  return rows;
}

describe("draw preconditions", () => {
  it("needs at least three JOINED participants", async () => {
    const { circleId, organizer } = await setupCircle(1);
    const r = await organizer.client.draw(circleId);
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("NOT_ENOUGH_PARTICIPANTS");
    expect(data(await organizer.client.organizerView(circleId)).draw).toEqual({
      canDraw: false,
      blockers: ["NOT_ENOUGH_PARTICIPANTS"],
    });
    expect(await db().assignment.count()).toBe(0);
  });

  it("refuses while any participant is still INVITED, then succeeds once they are revoked", async () => {
    const { circleId, organizer, pending } = await setupCircle(2, 1);
    expect(data(await organizer.client.organizerView(circleId)).draw.blockers).toEqual(["PENDING_INVITES"]);
    expect(errorCode(await organizer.client.draw(circleId))).toBe("PENDING_INVITES");
    expect(await db().assignment.count()).toBe(0);

    const small = await setupCircle(1, 1);
    expect(data(await small.organizer.client.organizerView(small.circleId)).draw.blockers).toEqual([
      "NOT_ENOUGH_PARTICIPANTS",
      "PENDING_INVITES",
    ]);

    data(await organizer.client.revokeInvite(circleId, pending[0].participantId));
    expect(data(await organizer.client.draw(circleId))).toEqual({ alreadyDrawn: false });
    await expectValidDraw(circleId);
  });
});

describe("draw", () => {
  it("writes a full valid assignment respecting exclusions and is deterministic with a seeded source", async () => {
    const { circleId, organizer, members } = await setupCircle(4);
    const [a, b, c] = members.map((m) => m.participantId);
    data(await organizer.client.addExclusion(circleId, a, b, true));
    data(await organizer.client.addExclusion(circleId, organizer.participantId, c, false));

    expect(await runDraw(organizer.accountId, circleId, seededRandom(42))).toEqual({ alreadyDrawn: false });
    const rows = await expectValidDraw(circleId);
    const circle = await db().circle.findUniqueOrThrow({ where: { id: circleId } });
    expect(circle.state).toBe("DRAWN");
    expect(circle.drawnAt).not.toBeNull();

    // A repeat keeps the original result.
    expect(data(await organizer.client.draw(circleId))).toEqual({ alreadyDrawn: true });
    expect(await runDraw(organizer.accountId, circleId, seededRandom(7))).toEqual({ alreadyDrawn: true });
    expect(await assignments(circleId)).toEqual(rows);
  });

  it("rolls back on an impossible draw: no assignment rows, still OPEN", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    // The organizer may give to nobody.
    for (const m of members) data(await organizer.client.addExclusion(circleId, organizer.participantId, m.participantId, false));
    const r = await organizer.client.draw(circleId);
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("DRAW_IMPOSSIBLE");
    expect(await db().assignment.count()).toBe(0);
    expect(await db().circle.findUniqueOrThrow({ where: { id: circleId } })).toMatchObject({ state: "OPEN", drawnAt: null });

    // Fix the exclusions and it works.
    data(await organizer.client.removeExclusion(circleId, organizer.participantId, members[0].participantId, false));
    expect(data(await organizer.client.draw(circleId))).toEqual({ alreadyDrawn: false });
    await expectValidDraw(circleId);
  });
});

describe("exclusions", () => {
  it("are directed, optionally mutual, idempotent and checked for membership", async () => {
    const { circleId, organizer, members, pending } = await setupCircle(2, 1);
    const [a, b] = members.map((m) => m.participantId);
    const pairs = async () =>
      (await db().exclusion.findMany({ where: { circleId } })).map((e) => `${e.giverId}>${e.recipientId}`).sort();

    data(await organizer.client.addExclusion(circleId, a, b, true));
    data(await organizer.client.addExclusion(circleId, a, b, true));
    expect(await pairs()).toEqual([`${a}>${b}`, `${b}>${a}`].sort());

    data(await organizer.client.removeExclusion(circleId, b, a, false));
    expect(await pairs()).toEqual([`${a}>${b}`]);
    data(await organizer.client.removeExclusion(circleId, b, a, false));
    data(await organizer.client.removeExclusion(circleId, a, b, true));
    expect(await pairs()).toEqual([]);

    // INVITED participants can be excluded too.
    data(await organizer.client.addExclusion(circleId, pending[0].participantId, a, false));
    expect(data(await organizer.client.organizerView(circleId)).exclusions).toEqual([{ giverId: pending[0].participantId, recipientId: a }]);

    const self = await organizer.client.addExclusion(circleId, a, a, false);
    expect(self.status).toBe(400);
    expect(errorCode(self)).toBe("EXCLUSION_SELF");
    expect(errorCode(await organizer.client.addExclusion(circleId, a, "nope", true))).toBe("NOT_FOUND");
    const other = await setupCircle(1);
    expect(errorCode(await organizer.client.addExclusion(circleId, a, other.members[0].participantId, true))).toBe("NOT_FOUND");
  });
});

describe("concurrency", () => {
  it("two concurrent draws: exactly one draws, both succeed, assignments unchanged", async () => {
    for (let round = 0; round < 3; round++) {
      const { circleId, organizer } = await setupCircle(4);
      const [r1, r2] = await Promise.all([organizer.client.draw(circleId), organizer.client.draw(circleId)]);
      const outcomes = [data(r1), data(r2)].map((o) => o.alreadyDrawn).sort();
      expect(outcomes).toEqual([false, true]);
      const rows = await expectValidDraw(circleId);

      const [r3, r4] = await Promise.all([
        runDraw(organizer.accountId, circleId, seededRandom(1)),
        runDraw(organizer.accountId, circleId, seededRandom(2)),
      ]);
      expect([r3, r4]).toEqual([{ alreadyDrawn: true }, { alreadyDrawn: true }]);
      expect(await assignments(circleId)).toEqual(rows);
    }
  });

  it("a draw racing an invite accept ends consistent", async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 6; round++) {
      const { circleId, organizer, pending } = await setupCircle(2, 1);
      const joiner = await signedUp("racer");
      const [drawRes, acceptRes] = await Promise.all([
        organizer.client.draw(circleId),
        joiner.client.acceptInvite(pending[0].token, "Racer", "racing wish"),
      ]);
      // Accept is always allowed here (the draw cannot pass while the place is INVITED).
      expect(data(acceptRes)).toEqual({ circleId });
      const circle = await db().circle.findUniqueOrThrow({ where: { id: circleId } });
      if (drawRes.body.ok) {
        // Accept landed first; the draw included the new participant.
        seen.add("accept-then-draw");
        expect(circle.state).toBe("DRAWN");
        const rows = await expectValidDraw(circleId);
        expect(rows).toHaveLength(4);
      } else {
        seen.add("draw-refused");
        expect(errorCode(drawRes)).toBe("PENDING_INVITES");
        expect(circle.state).toBe("OPEN");
        expect(await db().assignment.count({ where: { circleId } })).toBe(0);
        expect(data(await organizer.client.draw(circleId))).toEqual({ alreadyDrawn: false });
        expect(await expectValidDraw(circleId)).toHaveLength(4);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("a draw racing a reissue accept keeps one owner per place", async () => {
    const { circleId, organizer, members } = await setupCircle(3);
    const issued = data(await organizer.client.reissueInvite(circleId, members[0].participantId));
    const heir = await signedUp("heir");
    const [drawRes, acceptRes] = await Promise.all([
      organizer.client.draw(circleId),
      heir.client.acceptInvite(issued.token, "Heir", "w"),
    ]);
    expect(data(drawRes)).toEqual({ alreadyDrawn: false });
    expect(data(acceptRes)).toEqual({ circleId });
    await expectValidDraw(circleId);
    const place = await db().participant.findUniqueOrThrow({ where: { id: members[0].participantId } });
    expect(place.accountId).toBe(heir.accountId);
  });

  it("a draw racing an exclusion change: the exclusion lands first (and is honoured) or gets CIRCLE_DRAWN", async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 8; round++) {
      const { circleId, organizer, members } = await setupCircle(3);
      const [a, b] = members.map((m) => m.participantId);
      const [drawRes, exRes] = await Promise.all([
        organizer.client.draw(circleId),
        organizer.client.addExclusion(circleId, a, b, true),
      ]);
      expect(data(drawRes)).toEqual({ alreadyDrawn: false });
      const exclusions = await db().exclusion.count({ where: { circleId } });
      if (exRes.body.ok) {
        seen.add("exclusion-first");
        expect(exclusions).toBe(2);
      } else {
        seen.add("rejected");
        expect(errorCode(exRes)).toBe("CIRCLE_DRAWN");
        expect(exclusions).toBe(0);
      }
      // Either way, the stored draw honours every stored exclusion.
      await expectValidDraw(circleId);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("concurrent accepts of one invite: exactly one wins", async () => {
    const { circleId, organizer } = await setupCircle(0);
    const issued = data(await organizer.client.issueInvite(circleId, "Contested"));
    const racers = await Promise.all([signedUp("r"), signedUp("r"), signedUp("r")]);
    const results = await Promise.all(racers.map((r) => r.client.acceptInvite(issued.token, "R", "w")));
    const winners = results.filter((r) => r.body.ok);
    expect(winners).toHaveLength(1);
    for (const r of results.filter((x) => !x.body.ok)) expect(errorCode(r)).toBe("INVITE_USED");
    expect(await db().participant.count({ where: { circleId, status: "JOINED" } })).toBe(2);
  });
});
