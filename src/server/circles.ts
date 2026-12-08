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

const budget = (v: string | undefined) => (v === undefined ? undefined : v === "" ? null : v);

export async function listCircles(accountId: string): Promise<MyCircleSummary[]> {
  const rows = await db().participant.findMany({
    where: { accountId, status: "JOINED" },
    select: { displayName: true, isOrganizer: true, circle: { select: { id: true, name: true, state: true, createdAt: true } } },
    orderBy: { circle: { createdAt: "desc" } },
  });
  return rows.map((r) => ({
    id: r.circle.id,
    name: r.circle.name,
    state: r.circle.state,
    isOrganizer: r.isOrganizer,
    displayName: r.displayName ?? "",
  }));
}

/** Creates the circle with its creator as the joined organizer participant, atomically. */
export async function createCircle(accountId: string, input: CreateCircleRequest): Promise<{ circleId: string }> {
  if (!hit(LIMITS.createCirclePerAccount, accountId)) throw new AppError("RATE_LIMITED");
  const now = new Date();
  const circle = await db().circle.create({
    data: {
      name: input.name,
      giftBudget: budget(input.giftBudget) ?? null,
      participants: {
        create: {
          status: "JOINED",
          accountId,
          isOrganizer: true,
          displayName: input.displayName,
          wishlist: input.wishlist,
          joinedAt: now,
        },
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

/** Organizer, any state. Cascades to participants, invites, exclusions, assignments and wishlists. */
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

/** The caller's own place and, once drawn, only their recipient's name and wishlist. */
export async function participantView(accountId: string, circleId: string): Promise<ParticipantView> {
  const me = await requireMember(accountId, circleId);
  const [circle, mine, organizer, counts, assignment] = await Promise.all([
    db().circle.findUniqueOrThrow({ where: { id: circleId }, select: { id: true, name: true, giftBudget: true, state: true } }),
    db().participant.findUniqueOrThrow({ where: { id: me.participantId }, select: { displayName: true, wishlist: true } }),
    db().participant.findFirst({ where: { circleId, isOrganizer: true }, select: { displayName: true } }),
    db().participant.groupBy({ by: ["status"], where: { circleId }, _count: { _all: true } }),
    db().assignment.findUnique({
      where: { circleId_giverId: { circleId, giverId: me.participantId } },
      select: { recipient: { select: { displayName: true, wishlist: true } } },
    }),
  ]);
  const count = (s: "JOINED" | "INVITED") => counts.find((c) => c.status === s)?._count._all ?? 0;
  return {
    circle: {
      id: circle.id,
      name: circle.name,
      giftBudget: circle.giftBudget,
      state: circle.state,
      organizerDisplayName: organizer?.displayName ?? "",
      joinedCount: count("JOINED"),
      invitedCount: count("INVITED"),
    },
    me: {
      participantId: me.participantId,
      displayName: mine.displayName ?? "",
      wishlist: mine.wishlist ?? "",
      isOrganizer: me.isOrganizer,
    },
    assignment:
      circle.state === "DRAWN" && assignment
        ? { recipientDisplayName: assignment.recipient.displayName ?? "", recipientWishlist: assignment.recipient.wishlist ?? "" }
        : null,
  };
}

/** Membership, invite status and draw readiness. Never selects wishlists or assignments. */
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
      participants: {
        orderBy: [{ isOrganizer: "desc" }, { createdAt: "asc" }],
        select: {
          id: true,
          status: true,
          isOrganizer: true,
          displayName: true,
          inviteLabel: true,
          invites: {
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

  const joined = circle.participants.filter((p) => p.status === "JOINED").length;
  const invited = circle.participants.length - joined;
  const blockers: OrganizerView["draw"]["blockers"] = [];
  if (circle.state === "DRAWN") blockers.push("CIRCLE_DRAWN");
  else {
    if (joined < MIN_JOINED_TO_DRAW) blockers.push("NOT_ENOUGH_PARTICIPANTS");
    if (invited > 0) blockers.push("PENDING_INVITES");
  }

  return {
    circle: {
      id: circle.id,
      name: circle.name,
      giftBudget: circle.giftBudget,
      state: circle.state,
      drawnAt: circle.drawnAt?.toISOString() ?? null,
    },
    participants: circle.participants.map((p) => {
      const invite = p.invites[0];
      return {
        id: p.id,
        status: p.status,
        isOrganizer: p.isOrganizer,
        displayName: p.status === "JOINED" ? p.displayName : null,
        inviteLabel: p.inviteLabel,
        pendingInvite: invite ? { expiresAt: invite.expiresAt.toISOString(), expired: invite.expiresAt <= now } : null,
      };
    }),
    exclusions: circle.exclusions,
    draw: { canDraw: blockers.length === 0, blockers },
  };
}
