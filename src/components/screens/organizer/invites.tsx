"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { issueInviteRequest, type IssuedInvite } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useAction } from "@/components/lib/hooks";
import { buildInviteLink } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { TextField } from "@/components/ui/field";
import { LiveStatus } from "@/components/ui/status";
import { ActionStatus } from "./shared";

export type ShownInvite = { label: string; invite: IssuedInvite };

/** The freshly issued link, shown exactly once with a copy button. */
export function IssuedLinkPanel({ shown, onDismiss }: { shown: ShownInvite; onDismiss: () => void }) {
  const { locale, t, fmt, formatDate } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const link = buildInviteLink(window.location.origin, locale, shown.invite.token);

  useEffect(() => {
    headingRef.current?.focus();
  }, [shown.invite.token]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("copied");
    } catch {
      inputRef.current?.select();
      setCopy("failed");
    }
  }

  return (
    <section aria-labelledby="issued-title" className="notice notice-warn mt-4">
      <h3 id="issued-title" ref={headingRef} tabIndex={-1} className="text-lg">
        {fmt(t.manage.linkTitle, { label: shown.label })}
      </h3>
      <p className="mt-1 font-semibold">{t.manage.linkWarning}</p>
      <label htmlFor="issued-link" className="field-label mt-3">
        {t.manage.linkField}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="issued-link"
          ref={inputRef}
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="input text-sm"
          aria-describedby="issued-expiry"
        />
        <button type="button" className="btn btn-primary shrink-0" onClick={() => void copyLink()}>
          {copy === "copied" ? t.manage.copied : t.manage.copy}
        </button>
      </div>
      <p id="issued-expiry" className="field-hint">
        {fmt(t.manage.expires, { date: formatDate(shown.invite.expiresAt) })}
      </p>
      <LiveStatus tone={copy === "failed" ? "error" : "ok"}>
        {copy === "copied" ? t.manage.copied : copy === "failed" ? t.manage.copyFailed : null}
      </LiveStatus>
      <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={onDismiss}>
        {t.common.done}
      </button>
    </section>
  );
}

export function IssueInviteForm({ circleId, onIssued }: { circleId: string; onIssued: (shown: ShownInvite) => void }) {
  const { t } = useI18n();
  const [label, setLabel] = useState("");
  const [fields, setFields] = useState<FieldErrors>({});
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const checked = validate(issueInviteRequest, { label });
    if (!checked.ok) {
      setFields(checked.fields);
      action.fail({ code: "VALIDATION" });
      return;
    }
    setFields({});
    const res = await action.run(() => api("issueInvite", { params: { circleId }, body: checked.data }));
    if (res.ok) {
      setLabel("");
      onIssued({ label: checked.data.label, invite: res.data });
    } else {
      setFields(fieldsFromError(res.error));
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <TextField
        label={t.manage.label}
        hint={t.manage.labelHint}
        required
        maxLength={60}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        error={fields.label ? t.fields.label : null}
      />
      <button type="submit" className="btn btn-primary" disabled={action.busy}>
        {action.busy ? t.manage.issuing : t.manage.issue}
      </button>
      <ActionStatus state={action} />
    </form>
  );
}
