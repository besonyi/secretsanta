"use client";

import { useId, useState, type FormEvent } from "react";
import { exclusionRequest, type OrganizerView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useAction } from "@/components/lib/hooks";
import { useI18n } from "@/components/providers/i18n";
import { groupExclusions, type ExclusionRow as Row } from "@/components/lib/exclusions";
import { ActionStatus, participantName } from "./shared";

export function Exclusions({ view, onChanged }: { view: OrganizerView; onChanged: () => void }) {
  const { t, fmt } = useI18n();
  const id = useId();
  const [giverId, setGiverId] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [mutual, setMutual] = useState(true);
  const [fields, setFields] = useState<FieldErrors>({});
  const add = useAction();
  const remove = useAction();
  const locked = view.circle.state === "DRAWN";
  const names = new Map(view.participants.map((p) => [p.id, participantName(p)]));
  const nameOf = (pid: string) => names.get(pid) ?? "…";
  const rows = groupExclusions(view.exclusions);
  const describe = (r: Row) =>
    r.mutual ? fmt(t.manage.mutualPair, { a: nameOf(r.giverId), b: nameOf(r.recipientId) }) : fmt(t.manage.oneWay, { giver: nameOf(r.giverId), recipient: nameOf(r.recipientId) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const checked = validate(exclusionRequest, { giverId, recipientId, mutual });
    if (!checked.ok) {
      setFields(checked.fields);
      add.fail({ code: "VALIDATION" });
      return;
    }
    if (giverId === recipientId) {
      setFields({ giverId: true, recipientId: true });
      add.fail({ code: "EXCLUSION_SELF" });
      return;
    }
    setFields({});
    const res = await add.run(() => api("addExclusion", { params: { circleId: view.circle.id }, body: checked.data }), t.manage.exclusionAdded);
    if (res.ok) {
      setGiverId("");
      setRecipientId("");
      setMutual(true);
      onChanged();
    } else setFields(fieldsFromError(res.error));
  }

  async function removeRow(r: Row) {
    const res = await remove.run(
      () => api("removeExclusion", { params: { circleId: view.circle.id }, body: { giverId: r.giverId, recipientId: r.recipientId, mutual: r.mutual } }),
      t.manage.exclusionRemoved,
    );
    if (res.ok) onChanged();
  }

  const select = (
    which: "giverId" | "recipientId",
    value: string,
    onChange: (v: string) => void,
    label: string,
  ) => (
    <div className="mb-4 min-w-0 flex-1">
      <label htmlFor={`${id}-${which}`} className="field-label">
        {label}
      </label>
      <select
        id={`${id}-${which}`}
        className="input"
        value={value}
        required
        aria-invalid={fields[which] ? true : undefined}
        aria-describedby={fields[which] ? `${id}-${which}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t.manage.choose}</option>
        {view.participants.map((p) => (
          <option key={p.id} value={p.id}>
            {participantName(p)}
          </option>
        ))}
      </select>
      {fields[which] ? (
        <p id={`${id}-${which}-error`} className="field-error">
          {add.error?.code === "EXCLUSION_SELF" ? t.errors.EXCLUSION_SELF : t.fields[which]}
        </p>
      ) : null}
    </div>
  );

  return (
    <section className="section" aria-labelledby="exclusions-title">
      <h2 id="exclusions-title" className="section-title">
        {t.manage.exclusionsTitle}
      </h2>
      <p className="muted mb-4">{t.manage.exclusionsLead}</p>

      {rows.length === 0 ? (
        <p className="mb-4">{t.manage.exclusionsEmpty}</p>
      ) : (
        <ul className="mb-4 space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
              <span className="min-w-0 break-words">
                <span aria-hidden="true" className="mr-2 text-brass">
                  {r.mutual ? "⇄" : "→"}
                </span>
                {describe(r)}
              </span>
              {!locked ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm shrink-0"
                  aria-label={fmt(t.manage.removeLabel, { text: describe(r) })}
                  disabled={remove.busy}
                  onClick={() => void removeRow(r)}
                >
                  {t.manage.remove}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ActionStatus state={remove} />

      {locked ? (
        <p className="field-hint">{t.manage.exclusionsLocked}</p>
      ) : view.participants.length < 2 ? (
        <p className="field-hint">{t.manage.exclusionsNeedTwo}</p>
      ) : (
        <form onSubmit={submit} noValidate className="rounded-xl border border-dashed border-line p-4">
          <div className="flex flex-col sm:flex-row sm:gap-4">
            {select("giverId", giverId, setGiverId, t.manage.giver)}
            {select("recipientId", recipientId, setRecipientId, t.manage.recipient)}
          </div>
          <label className="mb-4 flex items-start gap-2">
            <input type="checkbox" className="mt-1 size-4 accent-[var(--pine)]" checked={mutual} onChange={(e) => setMutual(e.target.checked)} />
            <span>{t.manage.mutual}</span>
          </label>
          <button type="submit" className="btn btn-secondary" disabled={add.busy}>
            {t.manage.addExclusion}
          </button>
          <ActionStatus state={add} />
        </form>
      )}
    </section>
  );
}
