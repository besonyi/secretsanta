import { describe, expect, it } from "vitest";
import { cryptoRandom, seededRandom } from "@/domain/draw";

describe("seededRandom", () => {
  it("is reproducible for the same seed", () => {
    const a = seededRandom(123);
    const b = seededRandom(123);
    const seqA = Array.from({ length: 50 }, () => a.nextInt(1000));
    const seqB = Array.from({ length: 50 }, () => b.nextInt(1000));
    expect(seqA).toEqual(seqB);
  });

  it("differs across seeds", () => {
    const a = seededRandom(1);
    const b = seededRandom(2);
    const seqA = Array.from({ length: 20 }, () => a.nextInt(1000));
    const seqB = Array.from({ length: 20 }, () => b.nextInt(1000));
    expect(seqA).not.toEqual(seqB);
  });

  it("stays within [0, max) and covers the range", () => {
    const r = seededRandom(9);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) {
      const v = r.nextInt(5);
      expect(Number.isInteger(v) && v >= 0 && v < 5).toBe(true);
      seen.add(v);
    }
    expect(seen.size).toBe(5);
  });

  it("rejects invalid bounds", () => {
    expect(() => seededRandom(1).nextInt(0)).toThrow(RangeError);
    expect(() => seededRandom(1).nextInt(1.5)).toThrow(RangeError);
  });
});

describe("cryptoRandom", () => {
  it("stays within [0, max)", () => {
    for (let i = 0; i < 200; i++) {
      const v = cryptoRandom.nextInt(7);
      expect(Number.isInteger(v) && v >= 0 && v < 7).toBe(true);
    }
    expect(cryptoRandom.nextInt(1)).toBe(0);
  });

  it("rejects invalid bounds", () => {
    expect(() => cryptoRandom.nextInt(0)).toThrow(RangeError);
  });
});
