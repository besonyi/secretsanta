import { randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { limits, type Exclusion, type OrganizerCircles, type OrganizerView, type ParticipantView } from "@/contracts/santa";
import { draw } from "@/domain/draw";
import { findAccount, requireOrganizerAccount } from "./accounts";
import { database } from "./db";
import { ApiError } from "./errors";
import { hashToken, inviteLifetime, newToken, requireSession, universalInviteCircleId, universalInviteToken } from "./security";

const circleFields = { id: true, title: true, status: true } as const;
const exclusionFields = { giverId: true, recipientId: true } as const;

async function requireCircleOwner(tx: Prisma.TransactionClient, request: Request, circleId: string) {
  const { id: organizerId } = await requireOrganizerAccount(tx, request);
  const circle = await tx.circle.findUnique({ where: { id: circleId, organizerId }, select: circleFields });
  if (!circle) throw new ApiError("UNAUTHORIZED");
  return circle;
}

async function lockCircle(tx: Prisma.TransactionClient, circleId: string) {
  const [circle] = await tx.$queryRaw<{ status: "OPEN" | "DRAWN" }[]>`
    SELECT "status"::text AS "status" FROM "Circle" WHERE "id" = ${circleId}::uuid FOR UPDATE
  `;
  if (!circle) throw new ApiError("NOT_FOUND");
  return circle.status;
}

function changeOpenCircle<T>(
  request: Request,
  circleId: string,
  change: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return database().$transaction(async (tx) => {
    await requireCircleOwner(tx, request, circleId);
    if (await lockCircle(tx, circleId) === "DRAWN") throw new ApiError("ALREADY_DRAWN");
    return change(tx);
  });
}

export function createCircle(request: Request, title: string) {
  return database().$transaction(async (tx) => {
    const { id: organizerId } = await requireOrganizerAccount(tx, request);
    const { id: circleId } = await tx.circle.create({ data: { title, organizerId }, select: { id: true } });
    return { circleId };
  });
}

export async function listCircles(request: Request): Promise<OrganizerCircles> {
  const db = database();
  const { id: organizerId, username } = await requireOrganizerAccount(db, request);
  const circles = await db.circle.findMany({
    where: { organizerId }, select: circleFields, orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  return { username, circles };
}

export async function listParticipantCircles(request: Request): Promise<OrganizerCircles> {
  const db = database();
  const { id: accountId, username } = await requireOrganizerAccount(db, request);
  const circles = await db.circle.findMany({
    where: { participants: { some: { accountId } } },
    select: circleFields, orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  return { username, circles };
}

export function acceptInvitation(request: Request, token: string, name: string) {
  const tokenHash = hashToken(token);
  return database().$transaction(async (tx) => {
    const account = await requireOrganizerAccount(tx, request);
    const universalCircleId = universalInviteCircleId(token);
    if (universalCircleId) {
      const circleStatus = await lockCircle(tx, universalCircleId);
      if (circleStatus === "DRAWN") throw new ApiError("ALREADY_DRAWN");
      if (await tx.participant.findUnique({
        where: { circleId_accountId: { circleId: universalCircleId, accountId: account.id } }, select: { id: true },
      })) throw new ApiError("ACCOUNT_ALREADY_PARTICIPATES");
      if (await tx.participant.count({ where: { circleId: universalCircleId } }) >= limits.participants) {
        throw new ApiError("PARTICIPANT_LIMIT");
      }
      await tx.participant.create({
        data: {
          circleId: universalCircleId, name, accountId: account.id,
          invitation: { create: { tokenHash: hashToken(newToken()), status: "ACCEPTED", expiresAt: new Date(Date.now() + inviteLifetime) } },
        },
      });
      return { data: { circleId: universalCircleId } };
    }
    const lookup = await tx.invitation.findUnique({
      where: { tokenHash }, select: { circleId: true },
    });
    if (!lookup) throw new ApiError("INVALID_TOKEN");

    // Re-read the invitation after taking the same lock used by all organizer mutations.
    const circleId = lookup.circleId;
    const circleStatus = await lockCircle(tx, circleId);
    const invitation = await tx.invitation.findUnique({
      where: { tokenHash }, select: { status: true, participantId: true, expiresAt: true },
    });
    if (!invitation || invitation.status === "REVOKED") throw new ApiError("INVALID_TOKEN");
    if (invitation.status === "ACCEPTED") throw new ApiError("TOKEN_USED");
    if (invitation.expiresAt <= new Date()) throw new ApiError("EXPIRED_TOKEN");
    if (circleStatus === "DRAWN") throw new ApiError("ALREADY_DRAWN");

    if (await tx.participant.findUnique({
      where: { circleId_accountId: { circleId, accountId: account.id } }, select: { id: true },
    })) throw new ApiError("ACCOUNT_ALREADY_PARTICIPATES");

    const { participantId } = invitation;
    await tx.invitation.update({ where: { tokenHash }, data: { status: "ACCEPTED" } });
    await tx.participant.update({
      where: { circleId_id: { circleId, id: participantId } }, data: { name, accountId: account.id },
    });
    return { data: { circleId } };
  });
}

export function getOrganizer(request: Request, circleId: string): Promise<OrganizerView> {
  return database().$transaction(async (tx) => {
    const circle = await requireCircleOwner(tx, request, circleId);
    const [participants, exclusions] = await Promise.all([
      tx.participant.findMany({
        where: { circleId },
        select: { id: true, name: true, invitation: { select: { status: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      tx.exclusion.findMany({
        where: { circleId }, select: exclusionFields,
        orderBy: [{ giverId: "asc" }, { recipientId: "asc" }],
      }),
    ]);
    return {
      circle, exclusions,
      participants: participants.flatMap(({ id, name, invitation }) =>
        invitation ? [{ id, name, invitationStatus: invitation.status }] : [],
      ),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function getParticipant(request: Request, circleId: string): Promise<ParticipantView> {
  return database().$transaction(async (tx) => {
    const id = await participantIdFor(tx, request, circleId);
    const participant = await tx.participant.findUniqueOrThrow({
      where: { circleId_id: { circleId, id } },
      select: {
        circle: { select: circleFields },
        name: true,
        wish: true,
        assignmentAsGiver: { select: { recipient: { select: { name: true, wish: true } } } },
      },
    });
    return {
      circle: participant.circle,
      name: participant.name,
      wish: participant.wish,
      recipient: participant.circle.status === "DRAWN" ? participant.assignmentAsGiver?.recipient ?? null : null,
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function issueInvitation(request: Request, circleId: string, name?: string) {
  return changeOpenCircle(request, circleId, async (tx) => {
    if (name === undefined) return { token: universalInviteToken(circleId) };
    if (await tx.participant.count({ where: { circleId } }) >= limits.participants) {
      throw new ApiError("PARTICIPANT_LIMIT");
    }
    const token = newToken();
    await tx.participant.create({
      data: {
        circleId, name,
        invitation: {
          create: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + inviteLifetime) },
        },
      },
    });
    return { token };
  });
}

export function revokeInvitation(request: Request, circleId: string, participantId: string) {
  return changeOpenCircle(request, circleId, async (tx) => {
    const where = { circleId_participantId: { circleId, participantId } };
    const invite = await tx.invitation.findUnique({ where, select: { status: true } });
    if (!invite) throw new ApiError("NOT_FOUND");
    if (invite.status !== "PENDING") throw new ApiError("TOKEN_USED");

    await tx.invitation.update({ where, data: { status: "REVOKED" } });
    await tx.exclusion.deleteMany({
      where: { circleId, OR: [{ giverId: participantId }, { recipientId: participantId }] },
    });
    return null;
  });
}

async function participantIdFor(tx: Prisma.TransactionClient, request: Request, circleId: string) {
  const account = await findAccount(tx, request);
  if (account) {
    const participant = await tx.participant.findUnique({
      where: { circleId_accountId: { circleId, accountId: account.id } }, select: { id: true },
    });
    if (participant) return participant.id;
  }
  const id = await requireSession(tx, request, circleId, "participant");
  if (!id || !await tx.participant.findUnique({
    where: { circleId_id: { circleId, id }, accountId: null }, select: { id: true },
  })) throw new ApiError("UNAUTHORIZED");
  return id;
}

export function updateWish(request: Request, circleId: string, wish: string) {
  return database().$transaction(async (tx) => {
    const id = await participantIdFor(tx, request, circleId);
    await tx.participant.update({ where: { circleId_id: { circleId, id } }, data: { wish } });
    return null;
  });
}

export function updateExclusions(request: Request, circleId: string, exclusions: Exclusion[]) {
  return changeOpenCircle(request, circleId, async (tx) => {
    const invites = await tx.invitation.findMany({
      where: { circleId, status: { in: ["PENDING", "ACCEPTED"] } },
      select: { participantId: true },
    });
    const ids = new Set(invites.map(({ participantId }) => participantId));
    const seen = new Set<string>();
    for (const { giverId, recipientId } of exclusions) {
      const key = `${giverId}:${recipientId}`;
      if (giverId === recipientId || !ids.has(giverId) || !ids.has(recipientId) || seen.has(key)) {
        throw new ApiError("INVALID_INPUT");
      }
      seen.add(key);
    }

    await tx.exclusion.deleteMany({ where: { circleId } });
    if (exclusions.length) {
      await tx.exclusion.createMany({ data: exclusions.map((exclusion) => ({ circleId, ...exclusion })) });
    }
    return null;
  });
}

export function drawCircle(request: Request, circleId: string, closePending = false) {
  return changeOpenCircle(request, circleId, async (tx) => {
    const invites = await tx.invitation.findMany({
      where: { circleId, status: { in: ["PENDING", "ACCEPTED"] } },
      select: { status: true, participantId: true },
    });
    const pendingIds = invites.filter(({ status }) => status === "PENDING").map(({ participantId }) => participantId);
    if (pendingIds.length && !closePending) throw new ApiError("PENDING_INVITATIONS");

    const exclusions = await tx.exclusion.findMany({ where: { circleId }, select: exclusionFields });
    const acceptedIds = invites.filter(({ status }) => status === "ACCEPTED").map(({ participantId }) => participantId);
    const result = draw(acceptedIds, exclusions, randomInt);
    if (!result.ok) throw new ApiError(result.code);

    if (pendingIds.length) {
      await tx.invitation.updateMany({ where: { circleId, status: "PENDING" }, data: { status: "REVOKED" } });
      await tx.exclusion.deleteMany({
        where: { circleId, OR: [{ giverId: { in: pendingIds } }, { recipientId: { in: pendingIds } }] },
      });
    }
    await tx.assignment.createMany({ data: result.assignments.map((assignment) => ({ circleId, ...assignment })) });
    await tx.circle.update({ where: { id: circleId }, data: { status: "DRAWN" } });
    return null;
  });
}
