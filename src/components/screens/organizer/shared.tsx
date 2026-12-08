"use client";

import type { ActionState } from "@/components/lib/hooks";
import { useI18n } from "@/components/providers/i18n";
import { LiveStatus } from "@/components/ui/status";

/** Live region reporting one action's error or success. */
export function ActionStatus({ state }: { state: Pick<ActionState, "error" | "done"> }) {
  const { errorText } = useI18n();
  if (state.error) return <LiveStatus tone="error">{errorText(state.error.code)}</LiveStatus>;
  return <LiveStatus tone="ok">{state.done}</LiveStatus>;
}
