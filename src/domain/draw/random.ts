import { randomInt } from "node:crypto";
import type { RandomSource } from "@/contracts/santa";

function assertBound(maxExclusive: number): void {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
    throw new RangeError(`maxExclusive must be a positive safe integer, got ${maxExclusive}`);
  }
}

/** Production source: cryptographically secure, backed by `crypto.randomInt`. */
export const cryptoRandom: RandomSource = {
  nextInt(maxExclusive) {
    assertBound(maxExclusive);
    return randomInt(maxExclusive);
  },
};

/**
 * Deterministic source for tests (mulberry32). The same seed always yields the same sequence.
 * Not suitable for production draws.
 */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    nextInt(maxExclusive) {
      assertBound(maxExclusive);
      return Math.floor(next() * maxExclusive);
    },
  };
}
