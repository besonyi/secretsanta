import type { AcceptInviteRequest, InvitePreview } from "@/contracts/santa";
import { requireOpen } from "./access";
import { db } from "./db";
import { AppError, isUniqueViolation } from "./errors";
import { lockCircle, transaction, type Tx } from "./lock";
import { LIMITS, hit } from "./rate-limit";
import { hashToken } from "./tokens";

/*
 * One invite page serves both token kinds. A token is looked up first as a circle's join link
 * (stored as is, plain equality), then as a restore link (stored as a SHA-256 hash).
 */

type RestoreState = { revokedAt: Date | null; usedAt: Date | null; expiresAt: Date };

function assertUsable<T extends RestoreState>(link: T | null, now: Date): asserts link is T {
  if (!link || link.revokedAt) throw new AppError("INVITE_INVALID");
  if (link.usedAt) throw new AppError("INVITE_USED");
  if (link.expiresAt <= now) throw new AppError("INVITE_EXPIRED");
}

const circlePreviewSelect = {
  name: true,
  giftBudget: true,
  state: true,
  joinLinkActive: true,
  participants: { where: { isOrganizer: true }, select: { displayName: true } },
  _count: { select: { participants: true } },
} as const;

/** No auth needed; changes nothing. A join link previews even when paused or drawn, so the UI can explain. */
export async function previewInvite(ip: string, token: string): Promise<InvitePreview> {
  if (!hit(LIMITS.invitePreviewPerIp, ip)) throw new AppError("RATE_LIMITED");

  const circle = await db().circle.findUnique({ where: { joinLinkToken: token }, select: circlePreviewSelect });
  if (circle) {
    return {
      kind: "JOIN",
      circleName: circle.name,
      organizerDisplayName: circle.participants[0]?.displayName ?? "",
      giftBudget: circle.giftBudget,
      state: circle.state,
      participantCount: circle._count.participants,
      joiningPaused: !circle.joinLinkActive,
      current: null,
    };
  }

  const link = await db().restoreLink.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      revokedAt: true,
      usedAt: true,
      expiresAt: true,
      participant: { select: { displayName: true, wishlist: true, circle: { select: circlePreviewSelect } } },
    },
  });
  assertUsable(link, new Date());
  const { participant } = link;
  return {
    kind: "RESTORE",
    circleName: participant.circle.name,
    organizerDisplayName: participant.circle.participants[0]?.displayName ?? "",
    giftBudget: participant.circle.giftBudget,
    state: participant.circle.state,
    participantCount: participant.circle._count.participants,
    joiningPaused: false,
    current: { displayName: participant.displayName, wishlist: participant.wishlist },
  };
}

async function assertNotMember(tx: Tx, circleId: string, accountId: string): Promise<void> {
  const existing = await tx.participant.findUnique({ where: { circleId_accountId: { circleId, accountId } }, select: { id: true } });
  if (existing) throw new AppError("ALREADY_IN_CIRCLE");
}

/**
 * Join, under the circle lock: the token must still be the circle's join link, the account must
 * not already be a member, the circle must be OPEN and the link active. Reusable by many accounts.
 */
function join(accountId: string, circleId: string, input: AcceptInviteRequest): Promise<{ circleId: string }> {
  return transaction(async (tx) => {
    const circle = await lockCircle(tx, circleId);
    // Re-checked under the lock: the link may have been replaced meanwhile.
    if (!circle || circle.joinLinkToken !== input.token) throw new AppError("INVITE_INVALID");
    await assertNotMember(tx, circleId, accountId);
    requireOpen(circle);
    if (!circle.joinLinkActive) throw new AppError("JOINING_PAUSED");
    await tx.participant.create({
      data: { circleId, accountId, displayName: input.displayName, wishlist: input.wishlist },
    });
    return { circleId };
  });
}

/**
 * Restore, under the circle lock: the link must be unrevoked, unused and unexpired, and the
 * account must not already hold a place in the circle. Then the link is spent and the place
 * (wishlist and assignment) moves to this account; the previous account loses the circle.
 * Allowed in any circle state.
 */
function restore(accountId: string, circleId: string, tokenHash: string, input: AcceptInviteRequest): Promise<{ circleId: string }> {
  return transaction(async (tx) => {
    const circle = await lockCircle(tx, circleId);
    if (!circle) throw new AppError("INVITE_INVALID");
    // Re-read under the lock: the link may have been spent, superseded or its place removed.
    const link = await tx.restoreLink.findUnique({
      where: { tokenHash },
      select: { id: true, revokedAt: true, usedAt: true, expiresAt: true, participant: { select: { id: true, circleId: true } } },
    });
    const now = new Date();
    assertUsable(link, now);
    if (link.participant.circleId !== circleId) throw new AppError("INVITE_INVALID");
    await assertNotMember(tx, circleId, accountId);

    await tx.restoreLink.update({ where: { id: link.id }, data: { usedAt: now } });
    await tx.participant.update({
      where: { id: link.participant.id },
      data: { accountId, displayName: input.displayName, wishlist: input.wishlist },
    });
    return { circleId };
  });
}

/** Signed in. Joins through a join link or takes over a place through a restore link. */
export async function acceptInvite(accountId: string, ip: string, input: AcceptInviteRequest): Promise<{ circleId: string }> {
  const byAccount = hit(LIMITS.acceptPerAccount, accountId);
  const byIp = hit(LIMITS.acceptPerIp, ip);
  if (!byAccount || !byIp) throw new AppError("RATE_LIMITED");

  try {
    const circle = await db().circle.findUnique({ where: { joinLinkToken: input.token }, select: { id: true } });
    if (circle) return await join(accountId, circle.id, input);

    const tokenHash = hashToken(input.token);
    const link = await db().restoreLink.findUnique({ where: { tokenHash }, select: { participant: { select: { circleId: true } } } });
    if (!link) throw new AppError("INVITE_INVALID");
    return await restore(accountId, link.participant.circleId, tokenHash, input);
  } catch (e) {
    // Backstop for the (circleId, accountId) unique constraint.
    if (isUniqueViolation(e)) throw new AppError("ALREADY_IN_CIRCLE");
    throw e;
  }
}
