import {
  MIN_JOINED_TO_DRAW,
  type CreateCircleRequest,
  type MyCircleSummary,
  type OrganizerView,
  type ParticipantView,
  type UpdateCircleRequest,
  type UpdateMyParticipantRequest,
} from "@/contracts/santa";
import { requireMember, requireOpen, requireOrganizer, withLockedCircle } from "./access";
import { db } from "./db";
import { AppError } from "./errors";
import { LIMITS, hit } from "./rate-limit";
import { newToken } from "./tokens";

const budget = (v: string | undefined) => (v === undefined ? undefined : v === "" ? null : v);

export async function listCircles(accountId: string): Promise<MyCircleSummary[]> {
  const rows = await db().participant.findMany({
    where: { accountId },
    select: { displayName: true, isOrganizer: true, circle: { select: { id: true, name: true, state: true, createdAt: true } } },
    orderBy: { circle: { createdAt: "desc" } },
  });
  return rows.map((r) => ({
    id: r.circle.id,
    name: r.circle.name,
    state: r.circle.state,
    isOrganizer: r.isOrganizer,
    displayName: r.displayName,
  }));
}

/** Creates the circle, its active join link and its creator as the organizer participant, atomically. */
export async function createCircle(accountId: string, input: CreateCircleRequest): Promise<{ circleId: string }> {
  if (!hit(LIMITS.createCirclePerAccount, accountId)) throw new AppError("RATE_LIMITED");
  const circle = await db().circle.create({
    data: {
      name: input.name,
      giftBudget: budget(input.giftBudget) ?? null,
      joinLinkToken: newToken(),
      participants: {
        create: { accountId, isOrganizer: true, displayName: input.displayName, wishlist: input.wishlist },
      },
    },
    select: { id: true },
  });
  return { circleId: circle.id };
}

export function updateCircle(accountId: string, circleId: string, input: UpdateCircleRequest): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    await tx.circle.update({ where: { id: circleId }, data: { name: input.name, giftBudget: budget(input.giftBudget) } });
    return null;
  });
}

/** Organizer, any state. Cascades to participants, restore links, exclusions, assignments and wishlists. */
export function deleteCircle(accountId: string, circleId: string): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx) => {
    await tx.circle.delete({ where: { id: circleId } });
    return null;
  });
}

/** Display name only while OPEN; wishlist in any state. */
export function updateMyParticipant(accountId: string, circleId: string, input: UpdateMyParticipantRequest): Promise<null> {
  return withLockedCircle(accountId, circleId, "member", async (tx, circle, me) => {
    if (input.displayName !== undefined) requireOpen(circle);
    await tx.participant.update({
      where: { id: me.participantId },
      data: { displayName: input.displayName, wishlist: input.wishlist },
    });
    return null;
  });
}

/**
 * The caller's own place and, once drawn, only their recipient's name and wishlist. Never the
 * join link token: that is the organizer's to share.
 */
export async function participantView(accountId: string, circleId: string): Promise<ParticipantView> {
  const me = await requireMember(accountId, circleId);
  const [circle, mine, organizer, participantCount, assignment] = await Promise.all([
    db().circle.findUniqueOrThrow({
      where: { id: circleId },
      select: { id: true, name: true, giftBudget: true, state: true, drawnAt: true },
    }),
    db().participant.findUniqueOrThrow({ where: { id: me.participantId }, select: { displayName: true, wishlist: true } }),
    db().participant.findFirst({ where: { circleId, isOrganizer: true }, select: { displayName: true } }),
    db().participant.count({ where: { circleId } }),
    db().assignment.findUnique({
      where: { circleId_giverId: { circleId, giverId: me.participantId } },
      select: { recipient: { select: { displayName: true, wishlist: true } } },
    }),
  ]);
  return {
    circle: {
      id: circle.id,
      name: circle.name,
      giftBudget: circle.giftBudget,
      state: circle.state,
      organizerDisplayName: organizer?.displayName ?? "",
      participantCount,
      drawnAt: circle.drawnAt?.toISOString() ?? null,
    },
    me: {
      participantId: me.participantId,
      displayName: mine.displayName,
      wishlist: mine.wishlist,
      isOrganizer: me.isOrganizer,
    },
    assignment:
      circle.state === "DRAWN" && assignment
        ? { recipientDisplayName: assignment.recipient.displayName, recipientWishlist: assignment.recipient.wishlist }
        : null,
  };
}

/** Join link, membership, pending restore links and draw readiness. Never selects wishlists or assignments. */
export async function organizerView(accountId: string, circleId: string): Promise<OrganizerView> {
  await requireOrganizer(accountId, circleId);
  const now = new Date();
  const circle = await db().circle.findUniqueOrThrow({
    where: { id: circleId },
    select: {
      id: true,
      name: true,
      giftBudget: true,
      state: true,
      drawnAt: true,
      joinLinkToken: true,
      joinLinkActive: true,
      participants: {
        orderBy: [{ isOrganizer: "desc" }, { createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          isOrganizer: true,
          displayName: true,
          createdAt: true,
          restoreLinks: {
            where: { usedAt: null, revokedAt: null },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { expiresAt: true },
          },
        },
      },
      exclusions: { select: { giverId: true, recipientId: true }, orderBy: { id: "asc" } },
    },
  });

  const blockers: OrganizerView["draw"]["blockers"] = [];
  if (circle.state === "DRAWN") blockers.push("CIRCLE_DRAWN");
  else if (circle.participants.length < MIN_JOINED_TO_DRAW) blockers.push("NOT_ENOUGH_PARTICIPANTS");

  return {
    circle: {
      id: circle.id,
      name: circle.name,
      giftBudget: circle.giftBudget,
      state: circle.state,
      drawnAt: circle.drawnAt?.toISOString() ?? null,
    },
    joinLink: { token: circle.joinLinkToken, active: circle.joinLinkActive },
    participants: circle.participants.map((p) => {
      const link = p.restoreLinks[0];
      return {
        id: p.id,
        isOrganizer: p.isOrganizer,
        displayName: p.displayName,
        joinedAt: p.createdAt.toISOString(),
        pendingRestore: link ? { expiresAt: link.expiresAt.toISOString(), expired: link.expiresAt <= now } : null,
      };
    }),
    exclusions: circle.exclusions,
    draw: { canDraw: blockers.length === 0, blockers },
  };
}
