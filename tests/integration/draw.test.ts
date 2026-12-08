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

/** Every participant gives and receives exactly once, never to themselves, honouring exclusions. */
async function expectValidDraw(circleId: string) {
  const rows = await assignments(circleId);
  const participants = await db().participant.findMany({ where: { circleId }, select: { id: true } });
  const ids = new Set(participants.map((p) => p.id));
  const exclusions = await db().exclusion.findMany({ where: { circleId } });
  expect(rows).toHaveLength(participants.length);
  expect(new Set(rows.map((r) => r.giverId))).toEqual(ids);
  expect(new Set(rows.map((r) => r.recipientId))).toEqual(ids);
  for (const r of rows) {
    expect(r.giverId).not.toBe(r.recipientId);
    expect(exclusions.some((e) => e.giverId === r.giverId && e.recipientId === r.recipientId)).toBe(false);
  }
  return rows;
}

describe("draw preconditions", () => {
  it("needs at least three participants", async () => {
    const { circleId, organizer, joinToken } = await setupCircle(1);
    const r = await organizer.client.draw(circleId);
    expect(r.status).toBe(409);
    expect(errorCode(r)).toBe("NOT_ENOUGH_PARTICIPANTS");
    expect(data(await organizer.client.organizerView(circleId)).draw).toEqual({
      canDraw: false,
      blockers: ["NOT_ENOUGH_PARTICIPANTS"],
    });
    expect(await db().assignment.count()).toBe(0);
    expect(await db().circle.findUniqueOrThrow({ where: { id: circleId } })).toMatchObject({ state: "OPEN" });

    // A third participant joins: now it can draw.
    const third = await signedUp();
    data(await third.client.acceptInvite(joinToken, "Third", "w"));
    expect(data(await organizer.client.organizerView(circleId)).draw).toEqual({ canDraw: true, blockers: [] });
    expect(data(await organizer.client.draw(circleId))).toEqual({ alreadyDrawn: false });
    expect(await expectValidDraw(circleId)).toHaveLength(3);
  });

  it("removing a participant can drop the circle below three", async () => {
    const { circleId, organizer, members } = await setupCircle(2);
    expect(data(await organizer.client.organizerView(circleId)).draw.canDraw).toBe(true);
    data(await organizer.client.removeParticipant(circleId, members[0].participantId));
    expect(data(await organizer.client.organizerView(circleId)).draw.blockers).toEqual(["NOT_ENOUGH_PARTICIPANTS"]);
    expect(errorCode(await organizer.client.draw(circleId))).toBe("NOT_ENOUGH_PARTICIPANTS");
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
    expect(data(await members[0].client.participantView(circleId)).circle.drawnAt).toBe(circle.drawnAt!.toISOString());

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
    const { circleId, organizer, members } = await setupCircle(2);
    const [a, b] = members.map((m) => m.participantId);
    const pairs = async () =>
      (await db().exclusion.findMany({ where: { circleId } })).map((e) => `${e.giverId}>${e.recipientId}`).sort();

    data(await organizer.client.addExclusion(circleId, a, b, true));
    data(await organizer.client.addExclusion(circleId, a, b, true));
    expect(await pairs()).toEqual([`${a}>${b}`, `${b}>${a}`].sort());

    data(await organizer.client.removeExclusion(circleId, b, a, false));
    expect(await pairs()).toEqual([`${a}>${b}`]);
    expect(data(await organizer.client.organizerView(circleId)).exclusions).toEqual([{ giverId: a, recipientId: b }]);
    data(await organizer.client.removeExclusion(circleId, b, a, false));
    data(await organizer.client.removeExclusion(circleId, a, b, true));
    expect(await pairs()).toEqual([]);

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

  it("a draw racing a join: the joiner is in the draw or is refused with CIRCLE_DRAWN", async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 6; round++) {
      const { circleId, organizer, joinToken } = await setupCircle(2);
      const joiner = await signedUp("racer");
      const [drawRes, joinRes] = await Promise.all([
        organizer.client.draw(circleId),
        joiner.client.acceptInvite(joinToken, "Racer", "racing wish"),
      ]);
      // Three participants already: the draw always succeeds.
      expect(data(drawRes)).toEqual({ alreadyDrawn: false });
      const rows = await expectValidDraw(circleId);
      if (joinRes.body.ok) {
        seen.add("join-then-draw");
        expect(rows).toHaveLength(4);
        expect(data(await joiner.client.participantView(circleId)).assignment).not.toBeNull();
      } else {
        seen.add("draw-then-join");
        expect(errorCode(joinRes)).toBe("CIRCLE_DRAWN");
        expect(rows).toHaveLength(3);
        expect(errorCode(await joiner.client.participantView(circleId))).toBe("NOT_FOUND");
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("a draw racing a removal: the removed participant is never in a stored draw", async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 6; round++) {
      const { circleId, organizer, members } = await setupCircle(3);
      const target = members[0];
      const [drawRes, removeRes] = await Promise.all([
        organizer.client.draw(circleId),
        organizer.client.removeParticipant(circleId, target.participantId),
      ]);
      expect(data(drawRes)).toEqual({ alreadyDrawn: false });
      const rows = await expectValidDraw(circleId);
      if (removeRes.body.ok) {
        seen.add("remove-then-draw");
        expect(rows).toHaveLength(3);
        expect(rows.some((r) => r.giverId === target.participantId || r.recipientId === target.participantId)).toBe(false);
      } else {
        seen.add("draw-then-remove");
        expect(errorCode(removeRes)).toBe("CIRCLE_DRAWN");
        expect(rows).toHaveLength(4);
      }
    }
    expect(seen.size).toBeGreaterThan(0);

    // At exactly three, a removal that wins leaves too few to draw: nothing is written.
    const { circleId, organizer, members } = await setupCircle(2);
    const [drawRes, removeRes] = await Promise.all([
      organizer.client.draw(circleId),
      organizer.client.removeParticipant(circleId, members[0].participantId),
    ]);
    if (removeRes.body.ok) {
      expect(errorCode(drawRes)).toBe("NOT_ENOUGH_PARTICIPANTS");
      expect(await db().assignment.count({ where: { circleId } })).toBe(0);
    } else {
      expect(errorCode(removeRes)).toBe("CIRCLE_DRAWN");
      expect(await expectValidDraw(circleId)).toHaveLength(3);
    }
  });

  it("a draw racing a restore accept keeps one owner per place", async () => {
    const { circleId, organizer, members } = await setupCircle(3);
    const issued = data(await organizer.client.restoreLink(circleId, members[0].participantId));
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

  it("concurrent joins of the same account: exactly one place", async () => {
    const { circleId, joinToken } = await setupCircle(0);
    const racer = await signedUp("r");
    const results = await Promise.all([0, 1, 2, 3].map((i) => racer.client.acceptInvite(joinToken, `R${i}`, "w")));
    expect(results.filter((r) => r.body.ok)).toHaveLength(1);
    for (const r of results.filter((x) => !x.body.ok)) expect(errorCode(r)).toBe("ALREADY_IN_CIRCLE");
    expect(await db().participant.count({ where: { circleId, accountId: racer.accountId } })).toBe(1);
  });

  it("concurrent joins of different accounts all succeed", async () => {
    const { circleId, joinToken } = await setupCircle(0);
    const racers = await Promise.all([signedUp("r"), signedUp("r"), signedUp("r"), signedUp("r")]);
    const results = await Promise.all(racers.map((r, i) => r.client.acceptInvite(joinToken, `R${i}`, "w")));
    for (const r of results) expect(data(r)).toEqual({ circleId });
    expect(await db().participant.count({ where: { circleId } })).toBe(5);
  });

  it("concurrent accepts of one restore link: exactly one wins", async () => {
    const { circleId, organizer, members } = await setupCircle(1);
    const issued = data(await organizer.client.restoreLink(circleId, members[0].participantId));
    const racers = await Promise.all([signedUp("r"), signedUp("r"), signedUp("r")]);
    const results = await Promise.all(racers.map((r) => r.client.acceptInvite(issued.token, "R", "w")));
    const winners = results.filter((r) => r.body.ok);
    expect(winners).toHaveLength(1);
    for (const r of results.filter((x) => !x.body.ok)) expect(errorCode(r)).toBe("INVITE_USED");
    expect(await db().participant.count({ where: { circleId } })).toBe(2);
  });

  it("a join racing a link replacement: joins with the old token only if it landed first", async () => {
    for (let round = 0; round < 4; round++) {
      const { circleId, organizer, joinToken } = await setupCircle(0);
      const joiner = await signedUp("racer");
      const [joinRes, replaceRes] = await Promise.all([
        joiner.client.acceptInvite(joinToken, "Racer", "w"),
        organizer.client.updateJoinLink(circleId, { replace: true }),
      ]);
      expect(data(replaceRes).token).not.toBe(joinToken);
      const count = await db().participant.count({ where: { circleId } });
      if (joinRes.body.ok) expect(count).toBe(2);
      else {
        expect(errorCode(joinRes)).toBe("INVITE_INVALID");
        expect(count).toBe(1);
      }
    }
  });
});
