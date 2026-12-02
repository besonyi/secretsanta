import { describe, expect, it } from "vitest";
import type { Exclusion } from "@/contracts/santa";
import { draw } from "@/domain/draw";

const identityShuffle = (upperBound: number) => upperBound - 1;

function seeded(seed: number) {
  return (upperBound: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * upperBound);
  };
}

function verifyAssignments(ids: string[], exclusions: Exclusion[], assignments: Exclusion[]) {
  expect(assignments).toHaveLength(ids.length);
  expect(assignments.map(({ giverId }) => giverId).sort()).toEqual([...ids].sort());
  expect(assignments.map(({ recipientId }) => recipientId).sort()).toEqual([...ids].sort());

  for (const assignment of assignments) {
    expect(assignment.giverId).not.toBe(assignment.recipientId);
    expect(exclusions).not.toContainEqual(assignment);
  }
}

describe("SantaCircle draw", () => {
  it("assigns each of two participants to the other", () => {
    const ids = ["a", "b"];
    const result = draw(ids, [], identityShuffle);
    expect(result.ok).toBe(true);
    if (result.ok) verifyAssignments(ids, [], result.assignments);
  });

  it.each([{ ids: [] }, { ids: ["a"] }])("requires two participants for input $ids", ({ ids }) => {
    expect(draw(ids, [], identityShuffle)).toEqual({ ok: false, code: "TOO_FEW_PARTICIPANTS" });
  });

  it("treats exclusions as directed and reassigns earlier givers when needed", () => {
    const ids = ["a", "b", "c"];
    const exclusions = [{ giverId: "b", recipientId: "c" }];
    const result = draw(ids, exclusions, identityShuffle);
    expect(result.ok).toBe(true);
    if (result.ok) {
      verifyAssignments(ids, exclusions, result.assignments);
      expect(result.assignments).toContainEqual({ giverId: "c", recipientId: "b" });
    }
  });

  it("returns no partial assignments when two givers need the same recipient", () => {
    const exclusions = [
      { giverId: "a", recipientId: "b" },
      { giverId: "b", recipientId: "a" },
    ];
    expect(draw(["a", "b", "c"], exclusions, identityShuffle)).toEqual({ ok: false, code: "NO_MATCH" });
  });

  it("rejects duplicate participant identifiers", () => {
    expect(draw(["a", "a"], [], identityShuffle)).toEqual({ ok: false, code: "NO_MATCH" });
  });

  it("uses the random source to explore different valid assignments reproducibly", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const exclusions = [
      { giverId: "a", recipientId: "d" },
      { giverId: "b", recipientId: "e" },
      { giverId: "e", recipientId: "b" },
      { giverId: "c", recipientId: "a" },
    ];
    const outcomes = new Set<string>();

    for (const seed of [1, 2, 17, 42, 91]) {
      const result = draw(ids, exclusions, seeded(seed));
      expect(result).toEqual(draw(ids, exclusions, seeded(seed)));
      expect(result.ok).toBe(true);
      if (result.ok) {
        verifyAssignments(ids, exclusions, result.assignments);
        const recipientByGiver = new Map(result.assignments.map(({ giverId, recipientId }) => [giverId, recipientId]));
        outcomes.add(JSON.stringify(ids.map((id) => recipientByGiver.get(id))));
      }
    }

    expect(outcomes.size).toBeGreaterThan(1);
  });
});
