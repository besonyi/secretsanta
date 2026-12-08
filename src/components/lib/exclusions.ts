import type { OrganizerView } from "@/contracts/santa";

export type ExclusionRow = { key: string; giverId: string; recipientId: string; mutual: boolean };

/** Collapses directed exclusions into rows: a pair listed both ways becomes one mutual row. */
export function groupExclusions(exclusions: OrganizerView["exclusions"]): ExclusionRow[] {
  const set = new Set(exclusions.map((e) => `${e.giverId}\u0000${e.recipientId}`));
  const seen = new Set<string>();
  const rows: ExclusionRow[] = [];
  for (const e of exclusions) {
    const key = `${e.giverId}\u0000${e.recipientId}`;
    if (seen.has(key)) continue;
    const reverse = `${e.recipientId}\u0000${e.giverId}`;
    const mutual = set.has(reverse);
    seen.add(key);
    if (mutual) seen.add(reverse);
    rows.push({ key, giverId: e.giverId, recipientId: e.recipientId, mutual });
  }
  return rows;
}
