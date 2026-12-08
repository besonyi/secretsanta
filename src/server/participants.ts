import { RESTORE_TTL_DAYS, type IssuedRestoreLink, type JoinLinkDto, type UpdateJoinLinkRequest } from "@/contracts/santa";
import { requireOpen, withLockedCircle, type Membership } from "./access";
import { AppError } from "./errors";
import type { Tx } from "./lock";
import { LIMITS, hit } from "./rate-limit";
import { addDays, hashToken, newToken } from "./tokens";

/** Organizer, OPEN: pause/resume the join link and/or replace its token (the old one dies at once). */
export async function updateJoinLink(accountId: string, circleId: string, input: UpdateJoinLinkRequest): Promise<JoinLinkDto> {
  if (!hit(LIMITS.joinLinkPerAccount, accountId)) throw new AppError("RATE_LIMITED");
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const updated = await tx.circle.update({
      where: { id: circleId },
      data: { joinLinkActive: input.active, joinLinkToken: input.replace ? newToken() : undefined },
      select: { joinLinkToken: true, joinLinkActive: true },
    });
    return { token: updated.joinLinkToken, active: updated.joinLinkActive };
  });
}

/** Another participant of this circle (NOT_FOUND otherwise); never the caller's own place. */
async function otherParticipant(tx: Tx, circleId: string, participantId: string, me: Membership) {
  const p = await tx.participant.findUnique({ where: { id: participantId }, select: { id: true, circleId: true, isOrganizer: true } });
  if (!p || p.circleId !== circleId) throw new AppError("NOT_FOUND");
  if (p.id === me.participantId || p.isOrganizer) throw new AppError("CANNOT_TARGET_SELF");
  return p;
}

/** Organizer, OPEN, not self: deletes the participant with its exclusions and restore links. */
export function removeParticipant(accountId: string, circleId: string, participantId: string): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle, me) => {
    requireOpen(circle);
    const p = await otherParticipant(tx, circleId, participantId, me);
    // The foreign keys cascade too; deleting explicitly keeps the intent visible.
    await tx.exclusion.deleteMany({ where: { circleId, OR: [{ giverId: p.id }, { recipientId: p.id }] } });
    await tx.restoreLink.deleteMany({ where: { participantId: p.id } });
    await tx.participant.delete({ where: { id: p.id } });
    return null;
  });
}

/**
 * Organizer, any state, not self. A new single-use restore link hands the place, with its
 * wishlist and assignment, to whichever account accepts it; it supersedes any earlier one.
 */
export function createRestoreLink(accountId: string, circleId: string, participantId: string): Promise<IssuedRestoreLink> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, _circle, me) => {
    const p = await otherParticipant(tx, circleId, participantId, me);
    const now = new Date();
    await tx.restoreLink.updateMany({ where: { participantId: p.id, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    const token = newToken();
    const expiresAt = addDays(now, RESTORE_TTL_DAYS);
    await tx.restoreLink.create({ data: { participantId: p.id, tokenHash: hashToken(token), expiresAt } });
    // The plaintext token leaves the server exactly once, here.
    return { participantId: p.id, token, expiresAt: expiresAt.toISOString() };
  });
}
