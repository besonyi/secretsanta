import type { ExclusionRequest } from "@/contracts/santa";
import { requireOpen, withLockedCircle } from "./access";
import { AppError } from "./errors";
import type { Tx } from "./lock";

async function pairs(tx: Tx, circleId: string, input: ExclusionRequest) {
  if (input.giverId === input.recipientId) throw new AppError("EXCLUSION_SELF");
  const found = await tx.participant.count({ where: { circleId, id: { in: [input.giverId, input.recipientId] } } });
  if (found !== 2) throw new AppError("NOT_FOUND");
  const list = [{ giverId: input.giverId, recipientId: input.recipientId }];
  if (input.mutual) list.push({ giverId: input.recipientId, recipientId: input.giverId });
  return list;
}

/** Organizer, OPEN. Idempotent; `mutual` writes both directions in the same transaction. */
export function addExclusion(accountId: string, circleId: string, input: ExclusionRequest): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const list = await pairs(tx, circleId, input);
    await tx.exclusion.createMany({ data: list.map((p) => ({ circleId, ...p })), skipDuplicates: true });
    return null;
  });
}

/** Organizer, OPEN. Idempotent; `mutual` removes both directions in the same transaction. */
export function removeExclusion(accountId: string, circleId: string, input: ExclusionRequest): Promise<null> {
  return withLockedCircle(accountId, circleId, "organizer", async (tx, circle) => {
    requireOpen(circle);
    const list = await pairs(tx, circleId, input);
    await tx.exclusion.deleteMany({ where: { circleId, OR: list } });
    return null;
  });
}
