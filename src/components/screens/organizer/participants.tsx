"use client";

import { useState, type FormEvent } from "react";
import { updateInviteLabelRequest, type CircleState, type OrganizerParticipant } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useAction } from "@/components/lib/hooks";
import { useI18n } from "@/components/providers/i18n";
import { TextField } from "@/components/ui/field";
import { LiveStatus } from "@/components/ui/status";
import type { ShownInvite } from "./invites";
import { ActionStatus, participantName } from "./shared";

type Mode = "none" | "editLabel" | "revoke" | "reissue" | "restore";

function ParticipantRow({
  circleId,
  state,
  p,
  onChanged,
  onIssued,
}: {
  circleId: string;
  state: CircleState;
  p: OrganizerParticipant;
  onChanged: (notice?: string) => void;
  onIssued: (shown: ShownInvite) => void;
}) {
  const { t, fmt, formatDate } = useI18n();
  const [mode, setMode] = useState<Mode>("none");
  const [label, setLabel] = useState(p.inviteLabel ?? "");
  const [fields, setFields] = useState<FieldErrors>({});
  const action = useAction();
  const name = participantName(p);
  const params = { circleId, participantId: p.id };
  const isOpen = state === "OPEN";
  const invited = p.status === "INVITED";
  const canRestore = p.status === "JOINED" && !p.isOrganizer;

  function choose(next: Mode) {
    action.reset();
    setFields({});
    setMode(next);
  }

  async function saveLabel(e: FormEvent) {
    e.preventDefault();
    const checked = validate(updateInviteLabelRequest, { label });
    if (!checked.ok) {
      setFields(checked.fields);
      action.fail({ code: "VALIDATION" });
      return;
    }
    const res = await action.run(() => api("updateInviteLabel", { params, body: checked.data }), t.manage.labelSaved);
    if (res.ok) {
      setMode("none");
      onChanged();
    } else setFields(fieldsFromError(res.error));
  }

  async function revoke() {
    const res = await action.run(() => api("revokeInvite", { params }));
    // The row disappears, so the list announces the result.
    if (res.ok) onChanged(t.manage.revoked);
  }

  async function reissue() {
    const res = await action.run(() => api("reissueInvite", { params }));
    if (res.ok) {
      setMode("none");
      onIssued({ label: p.inviteLabel ?? name, invite: res.data });
      onChanged();
    }
  }

  const pending = p.pendingInvite;
  const pendingText = pending
    ? invited
      ? pending.expired
        ? t.manage.pendingExpired
        : fmt(t.manage.pendingUntil, { date: formatDate(pending.expiresAt) })
      : pending.expired
        ? t.manage.restoreExpired
        : fmt(t.manage.restoreUntil, { date: formatDate(pending.expiresAt) })
    : null;

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-display break-words text-lg font-semibold">{name}</span>
        {p.isOrganizer ? <span className="badge">{t.manage.you}</span> : null}
        <span className={`badge ${invited ? "border-brass" : ""}`}>{invited ? t.manage.statusINVITED : t.manage.statusJOINED}</span>
      </div>
      {p.displayName && p.inviteLabel ? <p className="muted text-sm">{fmt(t.manage.labelNote, { label: p.inviteLabel })}</p> : null}
      {pendingText ? <p className={`text-sm ${pending?.expired ? "font-semibold text-berry" : "muted"}`}>{pendingText}</p> : null}

      {mode === "none" ? (
        <div role="group" aria-label={fmt(t.manage.actionsFor, { name })} className="mt-2 flex flex-wrap gap-2">
          {invited && isOpen ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("editLabel")}>
                {t.manage.editLabel}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("reissue")}>
                {t.manage.reissue}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => choose("revoke")}>
                {t.manage.revoke}
              </button>
            </>
          ) : null}
          {canRestore ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose("restore")}>
              {t.manage.restore}
            </button>
          ) : null}
        </div>
      ) : null}

      {mode === "editLabel" ? (
        <form onSubmit={saveLabel} noValidate className="mt-3">
          <TextField
            label={t.manage.label}
            required
            maxLength={60}
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={fields.label ? t.fields.label : null}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary btn-sm" disabled={action.busy}>
              {action.busy ? t.common.saving : t.manage.saveLabel}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => choose("none")}>
              {t.common.cancel}
            </button>
          </div>
        </form>
      ) : null}

      {mode === "revoke" || mode === "reissue" || mode === "restore" ? (
        <div role="group" aria-labelledby={`confirm-${p.id}`} className="notice notice-warn mt-3">
          <p id={`confirm-${p.id}`}>
            {fmt(mode === "revoke" ? t.manage.revokeConfirm : mode === "reissue" ? t.manage.reissueConfirm : t.manage.restoreConfirm, {
              name,
            })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              autoFocus
              className={`btn btn-sm ${mode === "revoke" ? "btn-danger" : "btn-primary"}`}
              disabled={action.busy}
              onClick={() => void (mode === "revoke" ? revoke() : reissue())}
            >
              {mode === "revoke" ? t.manage.revokeYes : mode === "reissue" ? t.manage.reissueYes : t.manage.restoreYes}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => choose("none")}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : null}
      <ActionStatus state={action} />
    </li>
  );
}

export function ParticipantList({
  circleId,
  state,
  participants,
  onChanged,
  onIssued,
}: {
  circleId: string;
  state: CircleState;
  participants: OrganizerParticipant[];
  onChanged: () => void;
  onIssued: (shown: ShownInvite) => void;
}) {
  const { t } = useI18n();
  const [notice, setNotice] = useState<string | null>(null);
  const changed = (message?: string) => {
    setNotice(message ?? null);
    onChanged();
  };
  // Organizer first, then joined, then invited.
  const sorted = [...participants].sort(
    (a, b) => Number(b.isOrganizer) - Number(a.isOrganizer) || (a.status === b.status ? 0 : a.status === "JOINED" ? -1 : 1),
  );
  return (
    <>
      <ul className="divide-y divide-line">
        {sorted.map((p) => (
          <ParticipantRow
            key={`${p.id}:${p.status}:${p.inviteLabel ?? ""}`}
            circleId={circleId}
            state={state}
            p={p}
            onChanged={changed}
            onIssued={onIssued}
          />
        ))}
      </ul>
      <LiveStatus tone="ok">{notice}</LiveStatus>
      {participants.length <= 1 ? <p className="muted mt-2">{t.manage.participantsEmpty}</p> : null}
    </>
  );
}
