"use client";

import { useState, type FormEvent } from "react";
import { updateCircleRequest, type OrganizerView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useAction } from "@/components/lib/hooks";
import { useI18n } from "@/components/providers/i18n";
import { TextField } from "@/components/ui/field";
import { ActionStatus } from "./shared";

export function CircleSettings({ circle, onChanged }: { circle: OrganizerView["circle"]; onChanged: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(circle.name);
  const [giftBudget, setGiftBudget] = useState(circle.giftBudget ?? "");
  const [fields, setFields] = useState<FieldErrors>({});
  const action = useAction();
  const locked = circle.state === "DRAWN";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const checked = validate(updateCircleRequest, { name, giftBudget });
    if (!checked.ok) {
      setFields(checked.fields);
      action.fail({ code: "VALIDATION" });
      return;
    }
    setFields({});
    const res = await action.run(() => api("updateCircle", { params: { circleId: circle.id }, body: checked.data }), t.common.saved);
    if (res.ok) onChanged();
    else setFields(fieldsFromError(res.error));
  }

  return (
    <section id="settings" className="section scroll-mt-20" aria-labelledby="settings-title">
      <h2 id="settings-title" className="section-title">
        {t.manage.settingsTitle}
      </h2>
      {locked ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="muted">{t.manage.name}</dt>
            <dd className="font-semibold">{circle.name}</dd>
            <dt className="muted">{t.manage.budget}</dt>
            <dd className="font-semibold">{circle.giftBudget ?? "—"}</dd>
          </dl>
          <p className="field-hint">{t.manage.settingsLocked}</p>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          <TextField
            label={t.manage.name}
            required
            maxLength={80}
            enterKeyHint="next"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fields.name ? t.fields.name : null}
          />
          <TextField
            label={t.manage.budget}
            optionalLabel={t.common.optional}
            hint={t.manage.budgetHint}
            maxLength={80}
            enterKeyHint="done"
            value={giftBudget}
            onChange={(e) => setGiftBudget(e.target.value)}
            error={fields.giftBudget ? t.fields.giftBudget : null}
          />
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>
            {action.busy ? t.common.saving : t.common.save}
          </button>
          <ActionStatus state={action} />
        </form>
      )}
    </section>
  );
}
