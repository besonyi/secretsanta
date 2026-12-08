// TEMP: replaced by @/domain/draw at merge
//
// The only place the server imports the draw function from. At merge this file becomes:
//   export { findAssignments, cryptoRandom, seededRandom } from "@/domain/draw";
import { randomInt } from "node:crypto";
import type { Assignment, FindAssignments, RandomSource } from "@/contracts/santa";

export const cryptoRandom: RandomSource = { nextInt: (maxExclusive) => randomInt(maxExclusive) };

/** Deterministic mulberry32-based source for tests. */
export function seededRandom(seed: number): RandomSource {
  let a = seed >>> 0;
  return {
    nextInt(maxExclusive) {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return Math.floor(r * maxExclusive);
    },
  };
}

function shuffle<T>(items: T[], random: RandomSource): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = random.nextInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Backtracking perfect matching over shuffled givers and candidate recipients. */
export const findAssignments: FindAssignments = (participantIds, exclusions, random) => {
  const ids = [...participantIds];
  if (new Set(ids).size !== ids.length) return { ok: false, error: "INVALID_INPUT" };
  if (ids.length < 2) return { ok: false, error: "TOO_FEW_PARTICIPANTS" };
  const known = new Set(ids);
  const banned = new Set<string>();
  for (const e of exclusions) {
    if (!known.has(e.giverId) || !known.has(e.recipientId)) return { ok: false, error: "INVALID_INPUT" };
    banned.add(`${e.giverId}\u0000${e.recipientId}`);
  }

  const givers = shuffle(ids, random);
  const candidates = new Map(
    givers.map((g) => [g, shuffle(ids.filter((r) => r !== g && !banned.has(`${g}\u0000${r}`)), random)] as const),
  );
  const taken = new Set<string>();
  const result: Assignment[] = [];

  const solve = (i: number): boolean => {
    if (i === givers.length) return true;
    const giver = givers[i];
    for (const r of candidates.get(giver) ?? []) {
      if (taken.has(r)) continue;
      taken.add(r);
      result.push({ giverId: giver, recipientId: r });
      if (solve(i + 1)) return true;
      result.pop();
      taken.delete(r);
    }
    return false;
  };

  return solve(0) ? { ok: true, assignments: result } : { ok: false, error: "NO_VALID_ASSIGNMENT" };
};
