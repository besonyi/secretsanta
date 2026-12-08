"use client";

import { useId, useRef, useState } from "react";
import { copyText, shareOrCopy, type ShareData } from "@/components/lib/share";
import { useI18n } from "@/components/providers/i18n";
import { LiveStatus } from "./status";

type Feedback = "idle" | "copied" | "failed";

export function ShareIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12" />
      <path d="M7.5 7.5 12 3l4.5 4.5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}

function CopyIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h8" />
    </svg>
  );
}

/**
 * A link with Share (system share sheet, falling back to copying) and Copy buttons, and a
 * visible, announced "copied" confirmation. The link itself is a read-only, labelled field so it
 * can be selected by hand when the clipboard is unavailable.
 */
export function ShareLink({
  url,
  label,
  share,
  disabled = false,
  describedBy,
  tone = "light",
}: {
  url: string;
  label: string;
  share: Omit<ShareData, "url">;
  disabled?: boolean;
  describedBy?: string;
  tone?: "light" | "dark";
}) {
  const { t } = useI18n();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<Feedback>("idle");

  function report(ok: boolean) {
    setFeedback(ok ? "copied" : "failed");
    if (!ok) inputRef.current?.select();
  }

  async function onShare() {
    setFeedback("idle");
    const outcome = await shareOrCopy({ ...share, url });
    if (outcome === "copied") report(true);
    else if (outcome === "failed") report(false);
  }

  async function onCopy() {
    setFeedback("idle");
    report(await copyText(url));
  }

  return (
    <div>
      <label htmlFor={`${id}-link`} className="field-label">
        {label}
      </label>
      <input
        id={`${id}-link`}
        ref={inputRef}
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        aria-describedby={describedBy}
        className={`input link-field ${tone === "dark" ? "link-field-dark" : ""}`}
      />
      <div className="mt-3 flex flex-wrap gap-2 [&>button]:grow">
        <button type="button" className="btn btn-primary basis-40" disabled={disabled} onClick={() => void onShare()}>
          <ShareIcon />
          {t.share.share}
        </button>
        <button
          type="button"
          className={`btn ${tone === "dark" ? "btn-on-dark" : "btn-secondary"}`}
          disabled={disabled}
          onClick={() => void onCopy()}
        >
          <CopyIcon />
          {t.share.copy}
        </button>
      </div>
      <LiveStatus tone={feedback === "failed" ? "error" : "ok"}>
        {feedback === "copied" ? t.share.copied : feedback === "failed" ? t.share.copyFailed : null}
      </LiveStatus>
    </div>
  );
}
