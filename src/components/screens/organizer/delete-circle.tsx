"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { OrganizerView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { useAction } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { TextField } from "@/components/ui/field";
import { ActionStatus } from "./shared";

export function DeleteCircle({ circle }: { circle: OrganizerView["circle"] }) {
  const { locale, t, fmt } = useI18n();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (typed.trim() !== circle.name.trim()) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    const res = await action.run(() => api("deleteCircle", { params: { circleId: circle.id } }));
    if (res.ok) router.replace(paths.home(locale));
  }

  return (
    <section className="section" aria-labelledby="delete-title">
      <h2 id="delete-title" className="section-title text-berry">
        {t.manage.dangerTitle}
      </h2>
      <p className="mb-4">{t.manage.dangerText}</p>
      <form onSubmit={submit} noValidate>
        <TextField
          label={fmt(t.manage.deleteConfirmLabel, { name: circle.name })}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setMismatch(false);
          }}
          error={mismatch ? t.fields.confirmName : null}
        />
        <button type="submit" className="btn btn-danger" disabled={action.busy}>
          {action.busy ? t.manage.deleting : t.manage.deleteSubmit}
        </button>
        <ActionStatus state={action} />
      </form>
    </section>
  );
}
