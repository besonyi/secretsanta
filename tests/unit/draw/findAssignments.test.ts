import { describe, expect, it } from "vitest";
import type { Exclusion } from "@/contracts/santa";
import { findAssignments, seededRandom } from "@/domain/draw";
import { allValid, bruteForceExists, expectValid, identityRandom, ids, key } from "./helpers";

function draw(participantIds: readonly string[], exclusions: readonly Exclusion[] = [], seed = 1) {
  return findAssignments(participantIds, exclusions, seededRandom(seed));
}

function okAssignments(participantIds: readonly string[], exclusions: readonly Exclusion[] = [], seed = 1) {
  const result = draw(participantIds, exclusions, seed);
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
  expectValid(participantIds, exclusions, result.assignments);
  return result.assignments;
}

describe("findAssignments: basic cases", () => {
  it("two participants have exactly one solution: a mutual pair", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(okAssignments(["a", "b"], [], seed)).toEqual([
        { giverId: "a", recipientId: "b" },
        { giverId: "b", recipientId: "a" },
      ]);
    }
  });

  it("three participants: every result is valid and different seeds give different results", () => {
    const people = ["a", "b", "c"];
    const possible = new Set(allValid(people, []));
    expect(possible.size).toBe(2); // the two 3-cycles
    const seen = new Set<string>();
    for (let seed = 0; seed < 50; seed++) {
      const k = key(okAssignments(people, [], seed));
      expect(possible.has(k)).toBe(true);
      seen.add(k);
    }
    expect(seen.size).toBe(2);
  });

  it("four participants reach several solutions, including mutual pairs and multiple cycles", () => {
    const people = ids(4);
    const possible = new Set(allValid(people, []));
    expect(possible.size).toBe(9);
    const seen = new Set<string>();
    for (let seed = 0; seed < 300; seed++) seen.add(key(okAssignments(people, [], seed)));
    expect(seen.size).toBeGreaterThan(3);
    // Two disjoint mutual pairs (two cycles) is a reachable outcome.
    const twoCycles = [...seen].some((k) => {
      const map = new Map(k.split(",").map((p) => p.split(">") as [string, string]));
      return people.every((p) => map.get(map.get(p)!) === p);
    });
    expect(twoCycles).toBe(true);
  });

  it("is deterministic for the same seed and input", () => {
    const people = ids(10);
    const exclusions: Exclusion[] = [
      { giverId: "p0", recipientId: "p1" },
      { giverId: "p1", recipientId: "p0" },
      { giverId: "p3", recipientId: "p7" },
    ];
    for (let seed = 0; seed < 20; seed++) {
      expect(draw(people, exclusions, seed)).toEqual(draw(people, exclusions, seed));
    }
  });

  it("does not mutate its inputs", () => {
    const people = Object.freeze(["a", "b", "c", "d"]);
    const exclusions = Object.freeze([Object.freeze({ giverId: "a", recipientId: "b" })]);
    const result = findAssignments(people, exclusions, seededRandom(7));
    expect(result.ok).toBe(true);
    expect(people).toEqual(["a", "b", "c", "d"]);
    expect(exclusions).toEqual([{ giverId: "a", recipientId: "b" }]);
  });
});

describe("findAssignments: directed exclusions", () => {
  it("A↛B excluded but B→A allowed: three people force the cycle a→c→b→a", () => {
    const exclusions: Exclusion[] = [{ giverId: "a", recipientId: "b" }];
    for (let seed = 0; seed < 30; seed++) {
      expect(okAssignments(["a", "b", "c"], exclusions, seed)).toEqual([
        { giverId: "a", recipientId: "c" },
        { giverId: "b", recipientId: "a" },
        { giverId: "c", recipientId: "b" },
      ]);
    }
  });

  it("the reverse direction stays usable when only one direction is excluded", () => {
    const people = ids(4);
    const exclusions: Exclusion[] = [{ giverId: "p0", recipientId: "p1" }];
    let reverseUsed = false;
    for (let seed = 0; seed < 200; seed++) {
      const assignments = okAssignments(people, exclusions, seed);
      if (assignments.some((a) => a.giverId === "p1" && a.recipientId === "p0")) reverseUsed = true;
    }
    expect(reverseUsed).toBe(true);
  });

  it("mutual exclusions between couples are respected", () => {
    const people = ids(6);
    const exclusions: Exclusion[] = [];
    for (const [x, y] of [["p0", "p1"], ["p2", "p3"], ["p4", "p5"]]) {
      exclusions.push({ giverId: x, recipientId: y }, { giverId: y, recipientId: x });
    }
    for (let seed = 0; seed < 50; seed++) okAssignments(people, exclusions, seed);
  });

  it("redundant self-exclusions and duplicate exclusions are harmless", () => {
    const exclusions: Exclusion[] = [
      { giverId: "a", recipientId: "a" },
      { giverId: "a", recipientId: "b" },
      { giverId: "a", recipientId: "b" },
    ];
    okAssignments(["a", "b", "c"], exclusions);
  });
});

describe("findAssignments: impossible draws", () => {
  it("three people where one excludes both others", () => {
    const exclusions: Exclusion[] = [
      { giverId: "a", recipientId: "b" },
      { giverId: "a", recipientId: "c" },
    ];
    expect(draw(["a", "b", "c"], exclusions)).toEqual({ ok: false, error: "NO_VALID_ASSIGNMENT" });
  });

  it("three people where nobody may give to one person", () => {
    const exclusions: Exclusion[] = [
      { giverId: "b", recipientId: "a" },
      { giverId: "c", recipientId: "a" },
    ];
    expect(draw(["a", "b", "c"], exclusions)).toEqual({ ok: false, error: "NO_VALID_ASSIGNMENT" });
  });

  it("two people who exclude each other in one direction", () => {
    expect(draw(["a", "b"], [{ giverId: "b", recipientId: "a" }])).toEqual({
      ok: false,
      error: "NO_VALID_ASSIGNMENT",
    });
  });

  it("Hall violation: three givers restricted to the same two recipients", () => {
    // p0, p1, p2 may only give to p3 or p4 (and p3/p4 anywhere): 3 givers, 2 recipients.
    const people = ids(5);
    const exclusions: Exclusion[] = [];
    for (const g of ["p0", "p1", "p2"]) {
      for (const r of ["p0", "p1", "p2"]) if (g !== r) exclusions.push({ giverId: g, recipientId: r });
    }
    expect(bruteForceExists(people, exclusions)).toBe(false);
    expect(draw(people, exclusions)).toEqual({ ok: false, error: "NO_VALID_ASSIGNMENT" });
  });
});

describe("findAssignments: tight cases need augmenting paths", () => {
  // Unique solution a→c, c→b, b→d, d→a. With no shuffling (identityRandom), giver a is
  // processed first and tries b first, which is wrong; a greedy pass would then leave c with
  // nothing. Kuhn's algorithm must re-route a to c via an augmenting path.
  const people = ["a", "b", "c", "d"];
  const exclusions: Exclusion[] = [
    { giverId: "a", recipientId: "d" },
    { giverId: "b", recipientId: "a" },
    { giverId: "b", recipientId: "c" },
    { giverId: "c", recipientId: "a" },
    { giverId: "c", recipientId: "d" },
    { giverId: "d", recipientId: "b" },
    { giverId: "d", recipientId: "c" },
  ];
  const expected = [
    { giverId: "a", recipientId: "c" },
    { giverId: "b", recipientId: "d" },
    { giverId: "c", recipientId: "b" },
    { giverId: "d", recipientId: "a" },
  ];

  it("has exactly one valid assignment", () => {
    expect(allValid(people, exclusions)).toEqual([key(expected)]);
  });

  it("naive greedy in input order fails on it", () => {
    const banned = new Set(exclusions.map((e) => `${e.giverId}>${e.recipientId}`));
    const taken = new Set<string>();
    let failed = false;
    for (const g of people) {
      const r = people.find((x) => x !== g && !taken.has(x) && !banned.has(`${g}>${x}`));
      if (r === undefined) {
        failed = true;
        break;
      }
      taken.add(r);
    }
    expect(failed).toBe(true);
  });

  it("finds it with the unshuffled order (forced augmenting path)", () => {
    const result = findAssignments(people, exclusions, identityRandom);
    expect(result).toEqual({ ok: true, assignments: expected });
  });

  it("finds it for every seed", () => {
    for (let seed = 0; seed < 100; seed++) expect(okAssignments(people, exclusions, seed)).toEqual(expected);
  });

  it("finds the unique long cycle among 12 people for every seed", () => {
    // Each giver p_i may choose p_{i+1} or p_{i+2} (mod n), except p_{n-1}, which may only give
    // to p0. Then p1 is reachable only from p0, which forces the whole chain p_i → p_{i+1};
    // any early choice of p_{i+2} must be undone by an augmenting path.
    const n = 12;
    const people12 = ids(n);
    const exclusions12: Exclusion[] = [];
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        const allowed = r === (g + 1) % n || (r === (g + 2) % n && g !== n - 1);
        if (g !== r && !allowed) exclusions12.push({ giverId: people12[g], recipientId: people12[r] });
      }
    }
    const expected12 = people12.map((giverId, g) => ({ giverId, recipientId: people12[(g + 1) % n] }));
    for (let seed = 0; seed < 100; seed++) {
      expect(okAssignments(people12, exclusions12, seed)).toEqual(expected12);
    }
  });
});

describe("findAssignments: invalid input", () => {
  it("rejects fewer than two participants", () => {
    expect(draw([])).toEqual({ ok: false, error: "TOO_FEW_PARTICIPANTS" });
    expect(draw(["a"])).toEqual({ ok: false, error: "TOO_FEW_PARTICIPANTS" });
  });

  it("rejects duplicate IDs", () => {
    expect(draw(["a", "b", "a"])).toEqual({ ok: false, error: "INVALID_INPUT" });
    expect(draw(["a", "a"])).toEqual({ ok: false, error: "INVALID_INPUT" });
  });

  it("rejects exclusions naming unknown IDs", () => {
    expect(draw(["a", "b", "c"], [{ giverId: "a", recipientId: "z" }])).toEqual({
      ok: false,
      error: "INVALID_INPUT",
    });
    expect(draw(["a", "b", "c"], [{ giverId: "z", recipientId: "a" }])).toEqual({
      ok: false,
      error: "INVALID_INPUT",
    });
  });
});

describe("findAssignments: invariants over reproducible random inputs", () => {
  it("200 seeded cases, sizes 2–15: ok results satisfy every invariant, errors are confirmed by brute force", () => {
    const gen = seededRandom(20261208);
    let okCount = 0;
    let errorCount = 0;
    let bruteChecked = 0;
    for (let c = 0; c < 200; c++) {
      const n = 2 + gen.nextInt(14);
      const people = ids(n);
      const density = gen.nextInt(70) / 100; // 0%–69% of possible directed pairs excluded
      const exclusions: Exclusion[] = [];
      for (let g = 0; g < n; g++) {
        for (let r = 0; r < n; r++) {
          if (g !== r && gen.nextInt(100) < density * 100) {
            exclusions.push({ giverId: people[g], recipientId: people[r] });
          }
        }
      }
      const seed = gen.nextInt(2 ** 31);
      const result = findAssignments(people, exclusions, seededRandom(seed));
      expect(findAssignments(people, exclusions, seededRandom(seed))).toEqual(result);
      if (result.ok) {
        okCount++;
        expectValid(people, exclusions, result.assignments);
      } else {
        errorCount++;
        expect(result.error).toBe("NO_VALID_ASSIGNMENT");
        if (n <= 8) {
          bruteChecked++;
          expect(bruteForceExists(people, exclusions)).toBe(false);
        }
      }
    }
    // The generator must exercise both branches for the test to mean something.
    expect(okCount).toBeGreaterThan(20);
    expect(errorCount).toBeGreaterThan(5);
    expect(bruteChecked).toBeGreaterThan(0);
  });

  it("never misses a solution: for n ≤ 7, ok exactly when brute force finds one", () => {
    const gen = seededRandom(42);
    for (let c = 0; c < 300; c++) {
      const n = 2 + gen.nextInt(6);
      const people = ids(n);
      const exclusions: Exclusion[] = [];
      const threshold = gen.nextInt(80);
      for (let g = 0; g < n; g++) {
        for (let r = 0; r < n; r++) {
          if (g !== r && gen.nextInt(100) < threshold) exclusions.push({ giverId: people[g], recipientId: people[r] });
        }
      }
      const result = findAssignments(people, exclusions, seededRandom(c));
      expect(result.ok).toBe(bruteForceExists(people, exclusions));
    }
  });
});
