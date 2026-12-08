import { db } from "./db";
import { AppError } from "./errors";
import { lockCircle, transaction, type LockedCircle, type Tx } from "./lock";

export type Membership = {
  participantId: string;
  circleId: string;
  isOrganizer: boolean;
};

/**
 * session → account → participant of this circle. Non-members get NOT_FOUND so a circle's
 * existence never leaks. Pass `tx` to read inside a locked transaction.
 */
export async function requireMember(accountId: string, circleId: string, tx?: Tx): Promise<Membership> {
  const client = tx ?? db();
  const p = await client.participant.findUnique({
    where: { circleId_accountId: { circleId, accountId } },
    select: { id: true, circleId: true, isOrganizer: true, status: true },
  });
  if (!p || p.status !== "JOINED") throw new AppError("NOT_FOUND");
  return { participantId: p.id, circleId: p.circleId, isOrganizer: p.isOrganizer };
}

/** Member check plus the organizer role, taken from the circle (never from the client). */
export async function requireOrganizer(accountId: string, circleId: string, tx?: Tx): Promise<Membership> {
  const m = await requireMember(accountId, circleId, tx);
  if (!m.isOrganizer) throw new AppError("FORBIDDEN");
  return m;
}

/**
 * Runs `fn` in a transaction holding the circle lock, after checking the caller's role inside
 * the lock (a reissue may have just moved their place to another account).
 */
export function withLockedCircle<T>(
  accountId: string,
  circleId: string,
  role: "member" | "organizer",
  fn: (tx: Tx, circle: LockedCircle, me: Membership) => Promise<T>,
): Promise<T> {
  return transaction(async (tx) => {
    const circle = await lockCircle(tx, circleId);
    if (!circle) throw new AppError("NOT_FOUND");
    const me = role === "organizer" ? await requireOrganizer(accountId, circleId, tx) : await requireMember(accountId, circleId, tx);
    return fn(tx, circle, me);
  });
}

export const requireOpen = (circle: LockedCircle): void => {
  if (circle.state !== "OPEN") throw new AppError("CIRCLE_DRAWN");
};
