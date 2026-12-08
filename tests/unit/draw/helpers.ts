import { expect } from "vitest";
import type { Assignment, Exclusion, RandomSource } from "@/contracts/santa";

export function ids(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i}`);
}

/** Never swaps in Fisher–Yates (j = i), so every list keeps its original order. */
export const identityRandom: RandomSource = { nextInt: (max) => max - 1 };

export function key(assignments: readonly Assignment[]): string {
  return assignments.map((a) => `${a.giverId}>${a.recipientId}`).join(",");
}

export function expectValid(
  participantIds: readonly string[],
  exclusions: readonly Exclusion[],
  assignments: readonly Assignment[],
): void {
  expect(assignments).toHaveLength(participantIds.length);
  // Stable order: givers in input order.
  expect(assignments.map((a) => a.giverId)).toEqual([...participantIds]);
  const recipients = assignments.map((a) => a.recipientId);
  expect(new Set(recipients).size).toBe(participantIds.length);
  expect([...recipients].sort()).toEqual([...participantIds].sort());
  const banned = new Set(exclusions.map((e) => `${e.giverId}>${e.recipientId}`));
  for (const a of assignments) {
    expect(a.recipientId).not.toBe(a.giverId);
    expect(banned.has(`${a.giverId}>${a.recipientId}`)).toBe(false);
  }
}

/** Exhaustive search: does any valid assignment exist? */
export function bruteForceExists(participantIds: readonly string[], exclusions: readonly Exclusion[]): boolean {
  const n = participantIds.length;
  const banned = new Set(exclusions.map((e) => `${e.giverId}>${e.recipientId}`));
  const used = new Array<boolean>(n).fill(false);
  const search = (g: number): boolean => {
    if (g === n) return true;
    for (let r = 0; r < n; r++) {
      if (used[r] || r === g || banned.has(`${participantIds[g]}>${participantIds[r]}`)) continue;
      used[r] = true;
      if (search(g + 1)) return true;
      used[r] = false;
    }
    return false;
  };
  return n >= 2 && search(0);
}

/** Enumerate every valid assignment (small n only). */
export function allValid(participantIds: readonly string[], exclusions: readonly Exclusion[]): string[] {
  const n = participantIds.length;
  const banned = new Set(exclusions.map((e) => `${e.giverId}>${e.recipientId}`));
  const out: string[] = [];
  const pick: number[] = [];
  const used = new Array<boolean>(n).fill(false);
  const search = (g: number): void => {
    if (g === n) {
      out.push(key(pick.map((r, i) => ({ giverId: participantIds[i], recipientId: participantIds[r] }))));
      return;
    }
    for (let r = 0; r < n; r++) {
      if (used[r] || r === g || banned.has(`${participantIds[g]}>${participantIds[r]}`)) continue;
      used[r] = true;
      pick.push(r);
      search(g + 1);
      pick.pop();
      used[r] = false;
    }
  };
  search(0);
  return out;
}
