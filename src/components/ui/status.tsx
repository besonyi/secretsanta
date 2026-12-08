"use client";

import type { ReactNode } from "react";
import type { CircleState } from "@/contracts/santa";
import { useI18n } from "@/components/providers/i18n";

/**
 * Polite live region for async results. It is always rendered (even when empty) so screen
 * readers pick up the message when it appears.
 */
export function LiveStatus({ tone, children }: { tone?: "ok" | "error" | "info"; children?: ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true">
      {children ? (
        <p className={`notice mt-3 ${tone === "error" ? "notice-error" : tone === "ok" ? "notice-ok" : ""}`}>{children}</p>
      ) : null}
    </div>
  );
}

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-10 muted">
      <span aria-hidden="true" className="inline-block size-3 rounded-full bg-brass animate-pulse motion-reduce:animate-none" />
      <span>{label ?? t.common.loading}</span>
    </div>
  );
}

export function ErrorPanel({ message, onRetry, children }: { message: string; onRetry?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="notice notice-error my-6">
      <p className="font-semibold">{message}</p>
      {onRetry || children ? (
        <div className="mt-3 flex flex-wrap gap-3">
          {onRetry ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
              {t.common.retry}
            </button>
          ) : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function StateBadge({ state }: { state: CircleState }) {
  const { t } = useI18n();
  return <span className={`badge ${state === "OPEN" ? "badge-open" : "badge-drawn"}`}>{t.states[state]}</span>;
}
