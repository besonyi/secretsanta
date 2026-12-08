"use client";

import { useEffect, useRef, useState } from "react";
import type { OrganizerView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { useAction } from "@/components/lib/hooks";
import { buildInviteLink, SHARE_ANCHOR } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { ShareLink } from "@/components/ui/share-link";
import { ActionStatus } from "./shared";

/**
 * The circle's one shared join link: the first thing an organizer needs. Share opens the phone's
 * share sheet; pause/resume and "new link" go through `PATCH join-link`.
 */
export function JoinLinkCard({ view, onChanged }: { view: OrganizerView; onChanged: () => void }) {
  const { locale, t, fmt } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  // The PATCH response shows straight away; the reloaded view then agrees with it.
  const [updated, setJoinLink] = useState<OrganizerView["joinLink"] | null>(null);
  const joinLink = updated ?? view.joinLink;
  const action = useAction();
  const { circle } = view;
  const drawn = circle.state === "DRAWN";

  // Right after creating a circle we land here with `#join-link`: bring the card into focus.
  useEffect(() => {
    if (window.location.hash !== `#${SHARE_ANCHOR}`) return;
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.closest("section")?.scrollIntoView({ block: "start" });
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
  }, []);

  const url = typeof window === "undefined" ? "" : buildInviteLink(window.location.origin, locale, joinLink.token);
  const shareText = circle.giftBudget
    ? fmt(t.manage.shareTextBudget, { circle: circle.name, budget: circle.giftBudget })
    : fmt(t.manage.shareText, { circle: circle.name });

  async function update(body: { active: boolean } | { replace: true }, done: string) {
    const res = await action.run(() => api("updateJoinLink", { params: { circleId: circle.id }, body }), done);
    if (res.ok) {
      setJoinLink(res.data);
      setConfirmReplace(false);
      onChanged();
    }
  }

  return (
    <section id={SHARE_ANCHOR} aria-labelledby="join-link-title" className="join-card mt-6 scroll-mt-24">
      <h2 id="join-link-title" ref={headingRef} tabIndex={-1} className="section-title text-pine-ink outline-none">
        {t.manage.joinTitle}
      </h2>

      {drawn ? (
        <p role="status" className="opacity-90">
          {t.manage.joinClosed}
        </p>
      ) : (
        <>
          <p id="join-link-lead" className="mb-4 opacity-90">
            {t.manage.joinLead}
          </p>
          {!joinLink.active ? (
            <p id="join-link-paused" className="notice notice-warn mb-4 text-ink">
              {t.manage.joinPausedNote}
            </p>
          ) : null}
          <ShareLink
            url={url}
            label={t.manage.linkField}
            share={{ title: fmt(t.manage.shareTitle, { circle: circle.name }), text: shareText }}
            describedBy={joinLink.active ? "join-link-lead" : "join-link-paused"}
            tone="dark"
          />

          {confirmReplace ? (
            <div role="group" aria-labelledby="replace-confirm" className="notice notice-warn mt-4 text-ink">
              <p id="replace-confirm">{t.manage.replaceConfirm}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  autoFocus
                  className="btn btn-primary"
                  disabled={action.busy}
                  onClick={() => void update({ replace: true }, t.manage.replaced)}
                >
                  {t.manage.replaceYes}
                </button>
                <button type="button" className="btn btn-quiet" disabled={action.busy} onClick={() => setConfirmReplace(false)}>
                  {t.common.cancel}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-white/15 pt-4">
              <button
                type="button"
                className="btn btn-on-dark"
                disabled={action.busy}
                onClick={() => void update({ active: !joinLink.active }, joinLink.active ? t.manage.paused : t.manage.resumed)}
              >
                {joinLink.active ? t.manage.pause : t.manage.resume}
              </button>
              <button
                type="button"
                className="btn btn-on-dark"
                disabled={action.busy}
                onClick={() => {
                  action.reset();
                  setConfirmReplace(true);
                }}
              >
                {t.manage.replace}
              </button>
            </div>
          )}
        </>
      )}
      <ActionStatus state={action} />
    </section>
  );
}
