"use client";

import type { OrganizerParticipant } from "@/contracts/santa";
import type { ActionState } from "@/components/lib/hooks";
import { useI18n } from "@/components/providers/i18n";
import { LiveStatus } from "@/components/ui/status";

/** What the organizer calls a participant: their display name once joined, else the invite label. */
export const participantName = (p: OrganizerParticipant) => p.displayName ?? p.inviteLabel ?? "…";

/** Live region reporting one action's error or success. */
export function ActionStatus({ state }: { state: Pick<ActionState, "error" | "done"> }) {
  const { errorText } = useI18n();
  if (state.error) return <LiveStatus tone="error">{errorText(state.error.code)}</LiveStatus>;
  return <LiveStatus tone="ok">{state.done}</LiveStatus>;
}
