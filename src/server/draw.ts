import { MIN_JOINED_TO_DRAW, type DrawOutcome, type RandomSource } from "@/contracts/santa";
import { withLockedCircle } from "./access";
import { cryptoRandom, findAssignments } from "./draw-adapter";
import { AppError } from "./errors";

/**
 * Organizer only. Holding the circle lock: a repeat returns `alreadyDrawn` without changes;
 * otherwise ≥ MIN_JOINED_TO_DRAW participants, then all assignments plus the DRAWN transition
 * commit together. Any failure throws, rolling back so nothing is written.
 */
export function runDraw(accountId: string, circleId: string, random: RandomSource = cryptoRandom): Promise<DrawOutcome> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    if (circle.state === "DRAWN") return { alreadyDrawn: true };

    const participants = (await tx.participant.findMany({ where: { circleId }, select: { id: true } })).map((p) => p.id);
    if (participants.length < MIN_JOINED_TO_DRAW) throw new AppError("NOT_ENOUGH_PARTICIPANTS");

    const exclusions = await tx.exclusion.findMany({ where: { circleId }, select: { giverId: true, recipientId: true } });
    const result = findAssignments(participants, exclusions, random);
    if (!result.ok) throw new AppError("DRAW_IMPOSSIBLE");

    await tx.assignment.createMany({ data: result.assignments.map((a) => ({ circleId, ...a })) });
    await tx.circle.update({ where: { id: circleId }, data: { state: "DRAWN", drawnAt: new Date() } });
    return { alreadyDrawn: false };
  });
}
