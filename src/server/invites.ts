import {
  INVITE_TTL_DAYS,
  type AcceptInviteRequest,
  type InvitePreview,
  type IssuedInvite,
} from "@/contracts/santa";
import { requireOpen, withLockedCircle } from "./access";
import { db } from "./db";
import { AppError, isUniqueViolation } from "./errors";
import { lockCircle, transaction, type Tx } from "./lock";
import { LIMITS, hit } from "./rate-limit";
import { addDays, hashToken, newToken } from "./tokens";

type InviteState = { revokedAt: Date | null; usedAt: Date | null; expiresAt: Date };

function assertUsable<T extends InviteState>(invite: T | null, now: Date): asserts invite is T {
  if (!invite || invite.revokedAt) throw new AppError("INVITE_INVALID");
  if (invite.usedAt) throw new AppError("INVITE_USED");
  if (invite.expiresAt <= now) throw new AppError("INVITE_EXPIRED");
}

/** Creates a fresh invite for `participantId`, superseding (revoking) any outstanding one. */
async function createInvite(tx: Tx, participantId: string, kind: "JOIN" | "REISSUE"): Promise<IssuedInvite> {
  const now = new Date();
  await tx.invite.updateMany({ where: { participantId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
  const token = newToken();
  const expiresAt = addDays(now, INVITE_TTL_DAYS);
  await tx.invite.create({ data: { participantId, kind, tokenHash: hashToken(token), expiresAt } });
  // The plaintext token leaves the server exactly once, here.
  return { participantId, token, expiresAt: expiresAt.toISOString() };
}

async function findParticipantInCircle(tx: Tx, circleId: string, participantId: string) {
  const p = await tx.participant.findUnique({
    where: { id: participantId },
    select: { id: true, circleId: true, status: true, isOrganizer: true },
  });
  if (!p || p.circleId !== circleId) throw new AppError("NOT_FOUND");
  return p;
}

/** Organizer, OPEN: a new INVITED participant with a private label, plus its JOIN invite. */
export function issueInvite(accountId: string, circleId: string, label: string): Promise<IssuedInvite> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const p = await tx.participant.create({ data: { circleId, status: "INVITED", inviteLabel: label }, select: { id: true } });
    return createInvite(tx, p.id, "JOIN");
  });
}

/** Organizer, OPEN, INVITED only. */
export function updateInviteLabel(accountId: string, circleId: string, participantId: string, label: string): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const p = await findParticipantInCircle(tx, circleId, participantId);
    if (p.status !== "INVITED") throw new AppError("PARTICIPANT_NOT_INVITED");
    await tx.participant.update({ where: { id: p.id }, data: { inviteLabel: label } });
    return null;
  });
}

/** Organizer, OPEN, INVITED only: removes the participant with its invites and exclusions. */
export function revokeInvite(accountId: string, circleId: string, participantId: string): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const p = await findParticipantInCircle(tx, circleId, participantId);
    if (p.status !== "INVITED") throw new AppError("PARTICIPANT_NOT_INVITED");
    await tx.participant.delete({ where: { id: p.id } });
    return null;
  });
}

/**
 * Organizer; INVITED needs OPEN (new JOIN link), JOINED any state (REISSUE: hands the place,
 * with its wishlist and assignment, to whichever account accepts). Never the organizer's own place.
 */
export function reissueInvite(accountId: string, circleId: string, participantId: string): Promise<IssuedInvite> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle, me) => {
    const p = await findParticipantInCircle(tx, circleId, participantId);
    if (p.id === me.participantId || p.isOrganizer) throw new AppError("CANNOT_REISSUE_SELF");
    if (p.status === "INVITED") {
      requireOpen(circle);
      return createInvite(tx, p.id, "JOIN");
    }
    return createInvite(tx, p.id, "REISSUE");
  });
}

/** No auth needed; never consumes the invite. */
export async function previewInvite(ip: string, token: string): Promise<InvitePreview> {
  if (!hit(LIMITS.invitePreviewPerIp, ip)) throw new AppError("RATE_LIMITED");
  const invite = await db().invite.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      kind: true,
      revokedAt: true,
      usedAt: true,
      expiresAt: true,
      participant: {
        select: {
          displayName: true,
          wishlist: true,
          circle: {
            select: {
              name: true,
              giftBudget: true,
              state: true,
              participants: { where: { isOrganizer: true }, select: { displayName: true } },
            },
          },
        },
      },
    },
  });
  assertUsable(invite, new Date());
  const { participant, kind } = invite;
  return {
    kind,
    circleName: participant.circle.name,
    organizerDisplayName: participant.circle.participants[0]?.displayName ?? "",
    giftBudget: participant.circle.giftBudget,
    state: participant.circle.state,
    current: kind === "REISSUE" ? { displayName: participant.displayName ?? "", wishlist: participant.wishlist ?? "" } : null,
  };
}

/**
 * Signed in. Under the circle lock: the invite must be unrevoked, unused and unexpired, and the
 * account must not already hold a place in the circle. Then the invite is spent and the place
 * is claimed (JOIN) or moved to this account (REISSUE; the previous account loses the circle).
 */
export async function acceptInvite(accountId: string, ip: string, input: AcceptInviteRequest): Promise<{ circleId: string }> {
  const byAccount = hit(LIMITS.acceptPerAccount, accountId);
  const byIp = hit(LIMITS.acceptPerIp, ip);
  if (!byAccount || !byIp) throw new AppError("RATE_LIMITED");

  const tokenHash = hashToken(input.token);
  const found = await db().invite.findUnique({ where: { tokenHash }, select: { participant: { select: { circleId: true } } } });
  if (!found) throw new AppError("INVITE_INVALID");
  const circleId = found.participant.circleId;

  try {
    return await transaction(async (tx) => {
      const circle = await lockCircle(tx, circleId);
      if (!circle) throw new AppError("INVITE_INVALID");
      // Re-read under the lock: the invite may have been spent, revoked or superseded meanwhile.
      const invite = await tx.invite.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          kind: true,
          revokedAt: true,
          usedAt: true,
          expiresAt: true,
          participant: { select: { id: true, circleId: true, status: true } },
        },
      });
      const now = new Date();
      assertUsable(invite, now);
      const inv = invite;
      const place = inv.participant;
      if (place.circleId !== circleId) throw new AppError("INVITE_INVALID");

      if (inv.kind === "JOIN") {
        if (place.status !== "INVITED") throw new AppError("INVITE_USED");
        requireOpen(circle);
      } else if (place.status !== "JOINED") {
        throw new AppError("INVITE_INVALID");
      }

      const existing = await tx.participant.findUnique({
        where: { circleId_accountId: { circleId, accountId } },
        select: { id: true },
      });
      if (existing) throw new AppError("ALREADY_IN_CIRCLE");

      await tx.invite.update({ where: { id: inv.id }, data: { usedAt: now } });
      await tx.participant.update({
        where: { id: place.id },
        data: {
          status: "JOINED",
          accountId,
          displayName: input.displayName,
          wishlist: input.wishlist,
          ...(inv.kind === "JOIN" ? { joinedAt: now } : {}),
        },
      });
      return { circleId };
    });
  } catch (e) {
    // Backstop for the (circleId, accountId) unique constraint.
    if (isUniqueViolation(e)) throw new AppError("ALREADY_IN_CIRCLE");
    throw e;
  }
}
