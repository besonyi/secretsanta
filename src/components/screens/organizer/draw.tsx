"use client";

import Link from "next/link";
import { useState } from "react";
import { MIN_JOINED_TO_DRAW, type OrganizerView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { useAction } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { ActionStatus, participantName } from "./shared";

export function DrawPanel({ view, onChanged }: { view: OrganizerView; onChanged: () => void }) {
  const { locale, t, fmt, formatDate } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [already, setAlready] = useState(false);
  const action = useAction();
  const { circle, draw } = view;
  const joined = view.participants.filter((p) => p.status === "JOINED").length;
  const pendingNames = view.participants
    .filter((p) => p.status === "INVITED")
    .map(participantName)
    .join(", ");

  async function runDraw() {
    const res = await action.run(() => api("draw", { params: { circleId: circle.id } }));
    setConfirming(false);
    if (res.ok) {
      setAlready(res.data.alreadyDrawn);
      onChanged();
    }
  }

  return (
    <section className="section" aria-labelledby="draw-title">
      <h2 id="draw-title" className="section-title">
        {t.manage.drawTitle}
      </h2>

      {circle.state === "DRAWN" ? (
        <div role="status" className="notice notice-ok">
          <p className="font-semibold">{already ? t.manage.drawAlready : t.manage.drawDone}</p>
          {circle.drawnAt ? <p className="mt-1">{fmt(t.manage.drawnAt, { date: formatDate(circle.drawnAt) })}</p> : null}
          <Link href={paths.circle(locale, circle.id)} className="link mt-2 inline-block font-semibold">
            {t.manage.toParticipant}
          </Link>
        </div>
      ) : draw.canDraw ? (
        <>
          <p className="mb-3">{t.manage.drawReady}</p>
          {confirming ? (
            <div role="group" aria-labelledby="draw-confirm" className="notice notice-warn">
              <p id="draw-confirm">{t.manage.drawConfirm}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" autoFocus className="btn btn-primary" disabled={action.busy} onClick={() => void runDraw()}>
                  {action.busy ? t.manage.drawing : t.manage.drawYes}
                </button>
                <button type="button" className="btn btn-quiet" disabled={action.busy} onClick={() => setConfirming(false)}>
                  {t.common.cancel}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                action.reset();
                setConfirming(true);
              }}
            >
              {t.manage.drawStart}
            </button>
          )}
        </>
      ) : (
        <div className="notice">
          <p className="font-semibold">{t.manage.blockersTitle}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {draw.blockers.map((b) => (
              <li key={b}>
                {b === "NOT_ENOUGH_PARTICIPANTS"
                  ? fmt(t.manage.blockerNotEnough, { min: MIN_JOINED_TO_DRAW, n: joined })
                  : b === "PENDING_INVITES"
                    ? fmt(t.manage.blockerPending, { names: pendingNames })
                    : t.manage.blockerDrawn}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ActionStatus state={action} />
    </section>
  );
}
