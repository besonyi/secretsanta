import type { CircleState } from "@/contracts/santa";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

export type Tx = Prisma.TransactionClient;

/** Interactive transaction options shared by every circle-locking operation. */
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

export type LockedCircle = { id: string; state: CircleState; joinLinkToken: string; joinLinkActive: boolean };

/**
 * Takes the circle's row lock (`SELECT ... FOR UPDATE`) for the rest of the transaction.
 * Every operation that conflicts with the draw (membership, the join link, restore links,
 * exclusions, circle edits, the draw itself) calls this first and then re-reads state, so they
 * serialise per circle.
 * Returns null when the circle does not exist.
 */
export async function lockCircle(tx: Tx, circleId: string): Promise<LockedCircle | null> {
  const rows = await tx.$queryRaw<LockedCircle[]>`
    SELECT "id", "state"::text AS "state", "joinLinkToken", "joinLinkActive" FROM "Circle" WHERE "id" = ${circleId} FOR UPDATE`;
  return rows[0] ?? null;
}

/** Runs `fn` in an interactive transaction (READ COMMITTED) with default timeouts. */
export function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().$transaction(fn, TX_OPTIONS);
}
