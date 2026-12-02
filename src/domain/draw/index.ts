import type { Draw } from "@/contracts/santa";

function shuffled(ids: readonly string[], nextInt: (upperBound: number) => number) {
  const order = [...ids];
  for (let index = order.length - 1; index > 0; index--) {
    const other = nextInt(index + 1);
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

export const draw: Draw = (ids, exclusions, nextInt) => {
  if (ids.length < 2) return { ok: false, code: "TOO_FEW_PARTICIPANTS" };
  if (new Set(ids).size !== ids.length) return { ok: false, code: "NO_MATCH" };

  const forbidden = new Map(ids.map((id) => [id, new Set([id])]));
  for (const { giverId, recipientId } of exclusions) {
    forbidden.get(giverId)?.add(recipientId);
  }

  const candidates = new Map<string, string[]>();
  for (const [giverId, blocked] of forbidden) {
    candidates.set(giverId, shuffled(ids.filter((recipientId) => !blocked.has(recipientId)), nextInt));
  }

  const giverByRecipient = new Map<string, string>();

  function assign(giverId: string, visited: Set<string>): boolean {
    for (const recipientId of candidates.get(giverId) ?? []) {
      if (visited.has(recipientId)) continue;
      visited.add(recipientId);

      // An occupied recipient can be freed by moving their current giver along an augmenting path.
      const currentGiver = giverByRecipient.get(recipientId);
      if (currentGiver === undefined || assign(currentGiver, visited)) {
        giverByRecipient.set(recipientId, giverId);
        return true;
      }
    }
    return false;
  }

  for (const giverId of shuffled(ids, nextInt)) {
    if (!assign(giverId, new Set())) return { ok: false, code: "NO_MATCH" };
  }

  const assignments = Array.from(giverByRecipient, ([recipientId, giverId]) => ({ giverId, recipientId }));
  return { ok: true, assignments };
};
