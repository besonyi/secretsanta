import type { Assignment, FindAssignments, RandomSource } from "@/contracts/santa";

/** In-place Fisher–Yates shuffle driven by the given random source. */
function shuffle<T>(items: T[], random: RandomSource): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random.nextInt(i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
}

/**
 * Finds a perfect matching between givers and recipients (Kuhn's augmenting-path algorithm).
 * Givers and recipients are both the participant set; edge g→r exists when g ≠ r and {g, r}
 * is not excluded. Randomness comes from shuffling the giver order and every adjacency list,
 * so different sources tend to give different valid results; uniformity is not promised.
 * Always finds a solution when one exists. Pure: inputs are not mutated.
 */
export const findAssignments: FindAssignments = (participantIds, exclusions, random) => {
  const n = participantIds.length;
  const indexOf = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    if (indexOf.has(participantIds[i])) return { ok: false, error: "INVALID_INPUT" };
    indexOf.set(participantIds[i], i);
  }

  const forbidden: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (const { giverId, recipientId } of exclusions) {
    const g = indexOf.get(giverId);
    const r = indexOf.get(recipientId);
    if (g === undefined || r === undefined) return { ok: false, error: "INVALID_INPUT" };
    forbidden[g].add(r);
  }

  if (n < 2) return { ok: false, error: "TOO_FEW_PARTICIPANTS" };

  const adjacency: number[][] = [];
  for (let g = 0; g < n; g++) {
    const options: number[] = [];
    for (let r = 0; r < n; r++) {
      if (r !== g && !forbidden[g].has(r)) options.push(r);
    }
    if (options.length === 0) return { ok: false, error: "NO_VALID_ASSIGNMENT" };
    shuffle(options, random);
    adjacency.push(options);
  }

  const giverOrder = Array.from({ length: n }, (_, i) => i);
  shuffle(giverOrder, random);

  // giverOfRecipient[r] = giver currently matched to recipient r, or -1.
  const giverOfRecipient = new Array<number>(n).fill(-1);
  const visited = new Array<boolean>(n);

  const tryAugment = (g: number): boolean => {
    for (const r of adjacency[g]) {
      if (visited[r]) continue;
      visited[r] = true;
      if (giverOfRecipient[r] === -1 || tryAugment(giverOfRecipient[r])) {
        giverOfRecipient[r] = g;
        return true;
      }
    }
    return false;
  };

  for (const g of giverOrder) {
    visited.fill(false);
    if (!tryAugment(g)) return { ok: false, error: "NO_VALID_ASSIGNMENT" };
  }

  const recipientOfGiver = new Array<number>(n);
  for (let r = 0; r < n; r++) recipientOfGiver[giverOfRecipient[r]] = r;

  const assignments: Assignment[] = participantIds.map((giverId, g) => ({
    giverId,
    recipientId: participantIds[recipientOfGiver[g]],
  }));
  return { ok: true, assignments };
};
