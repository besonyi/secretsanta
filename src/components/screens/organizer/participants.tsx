"use client";

import { useEffect, useRef, useState } from "react";
import type { CircleState, IssuedRestoreLink, OrganizerParticipant } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { useAction } from "@/components/lib/hooks";
import { buildInviteLink } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { ShareLink } from "@/components/ui/share-link";
import { LiveStatus } from "@/components/ui/status";
import { ActionStatus } from "./shared";

type Mode = "none" | "remove" | "restore";

/** The one-time restore link, shown right under the person it is for. */
function RestoreLinkPanel({
  issued,
  name,
  circleName,
  onDismiss,
}: {
  issued: IssuedRestoreLink;
  name: string;
  circleName: string;
  onDismiss: () => void;
}) {
  const { locale, t, fmt, formatDate } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = `restore-title-${issued.participantId}`;
  const warnId = `restore-warn-${issued.participantId}`;

  useEffect(() => {
    headingRef.current?.focus();
  }, [issued.token]);

  return (
    <section aria-labelledby={titleId} className="notice notice-warn mt-3">
      <h3 id={titleId} ref={headingRef} tabIndex={-1} className="text-lg">
        {fmt(t.manage.restoreLinkTitle, { name })}
      </h3>
      <p id={warnId} className="mb-3 mt-1 font-semibold">
        {t.manage.restoreWarning} {fmt(t.manage.expires, { date: formatDate(issued.expiresAt) })}
      </p>
      <ShareLink
        url={buildInviteLink(window.location.origin, locale, issued.token)}
        label={t.manage.restoreLinkField}
        describedBy={warnId}
        share={{
          title: fmt(t.manage.restoreShareTitle, { circle: circleName }),
          text: fmt(t.manage.restoreShareText, { circle: circleName }),
        }}
      />
      <button type="button" className="btn btn-secondary mt-3" onClick={onDismiss}>
        {t.common.done}
      </button>
    </section>
  );
}

function ParticipantRow({
  circleId,
  circleName,
  state,
  p,
  onChanged,
}: {
  circleId: string;
  circleName: string;
  state: CircleState;
  p: OrganizerParticipant;
  onChanged: (notice?: string) => void;
}) {
  const { t, fmt, formatDate } = useI18n();
  const [mode, setMode] = useState<Mode>("none");
  const [issued, setIssued] = useState<IssuedRestoreLink | null>(null);
  const action = useAction();
  const name = p.displayName;
  const params = { circleId, participantId: p.id };
  const canRemove = state === "OPEN" && !p.isOrganizer;
  const canRestore = !p.isOrganizer;

  function choose(next: Mode) {
    action.reset();
    setMode(next);
  }

  async function remove() {
    const res = await action.run(() => api("removeParticipant", { params }));
    // The row disappears, so the list announces the result.
    if (res.ok) onChanged(t.manage.removed);
  }

  async function restore() {
    const res = await action.run(() => api("restoreLink", { params }));
    if (res.ok) {
      setMode("none");
      setIssued(res.data);
      onChanged();
    }
  }

  const pending = p.pendingRestore;
  const pendingText = pending
    ? pending.expired
      ? t.manage.restoreExpired
      : fmt(t.manage.restoreUntil, { date: formatDate(pending.expiresAt) })
    : null;

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-display min-w-0 break-words text-lg font-semibold">{name}</span>
        {p.isOrganizer ? <span className="badge border-brass">{t.manage.organizerBadge}</span> : null}
        {p.isOrganizer ? <span className="badge">{t.manage.you}</span> : null}
      </div>
      <p className="muted text-sm">{fmt(t.manage.joinedOn, { date: formatDate(p.joinedAt) })}</p>
      {pendingText && !issued ? <p className={`text-sm ${pending?.expired ? "font-semibold text-berry" : "muted"}`}>{pendingText}</p> : null}

      {mode === "none" && !issued && (canRemove || canRestore) ? (
        <div role="group" aria-label={fmt(t.manage.actionsFor, { name })} className="mt-2 flex flex-wrap gap-2">
          {canRestore ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("restore")}>
              {t.manage.restore}
            </button>
          ) : null}
          {canRemove ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => choose("remove")}>
              {t.manage.remove}
            </button>
          ) : null}
        </div>
      ) : null}

      {mode !== "none" ? (
        <div role="group" aria-labelledby={`confirm-${p.id}`} className="notice notice-warn mt-3">
          <p id={`confirm-${p.id}`}>{fmt(mode === "remove" ? t.manage.removeConfirm : t.manage.restoreConfirm, { name })}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              autoFocus
              className={`btn btn-sm ${mode === "remove" ? "btn-danger" : "btn-primary"}`}
              disabled={action.busy}
              onClick={() => void (mode === "remove" ? remove() : restore())}
            >
              {mode === "remove" ? t.manage.removeYes : t.manage.restoreYes}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={action.busy} onClick={() => choose("none")}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : null}

      {issued ? <RestoreLinkPanel issued={issued} name={name} circleName={circleName} onDismiss={() => setIssued(null)} /> : null}
      <ActionStatus state={action} />
    </li>
  );
}

export function ParticipantList({
  circleId,
  circleName,
  state,
  participants,
  onChanged,
}: {
  circleId: string;
  circleName: string;
  state: CircleState;
  participants: OrganizerParticipant[];
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [notice, setNotice] = useState<string | null>(null);
  const changed = (message?: string) => {
    setNotice(message ?? null);
    onChanged();
  };
  // Organizer first, then in the order people joined.
  const sorted = [...participants].sort(
    (a, b) => Number(b.isOrganizer) - Number(a.isOrganizer) || a.joinedAt.localeCompare(b.joinedAt),
  );
  return (
    <>
      <ul className="divide-y divide-line">
        {sorted.map((p) => (
          <ParticipantRow key={p.id} circleId={circleId} circleName={circleName} state={state} p={p} onChanged={changed} />
        ))}
      </ul>
      <LiveStatus tone="ok">{notice}</LiveStatus>
      {participants.length <= 1 ? <p className="muted mt-2">{t.manage.participantsEmpty}</p> : null}
    </>
  );
}
