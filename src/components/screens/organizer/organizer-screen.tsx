"use client";

import Link from "next/link";
import { useState } from "react";
import { useApiQuery, useRedirectOnUnauthenticated } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { ErrorPanel, Loading, StateBadge } from "@/components/ui/status";
import { DeleteCircle } from "./delete-circle";
import { DrawPanel } from "./draw";
import { Exclusions } from "./exclusions";
import { IssuedLinkPanel, IssueInviteForm, type ShownInvite } from "./invites";
import { ParticipantList } from "./participants";
import { CircleSettings } from "./settings";

/**
 * The organizer's screen. Built only from `OrganizerView`, which carries no assignments and no
 * wishlists — this screen must never show either.
 */
export function OrganizerScreen({ circleId }: { circleId: string }) {
  const { locale, t, errorText } = useI18n();
  const query = useApiQuery("organizerView", { circleId });
  const redirecting = useRedirectOnUnauthenticated(query.error);
  const [shown, setShown] = useState<ShownInvite | null>(null);

  if (query.status === "loading" || redirecting) {
    return (
      <div className="page">
        <Loading label={redirecting ? t.misc.redirecting : undefined} />
      </div>
    );
  }
  if (query.status === "error") {
    const code = query.error.code;
    return (
      <div className="page">
        <ErrorPanel message={errorText(code)} onRetry={code === "NOT_FOUND" || code === "FORBIDDEN" ? undefined : query.reload}>
          {code === "FORBIDDEN" ? (
            <Link href={paths.circle(locale, circleId)} className="btn btn-secondary btn-sm">
              {t.manage.toParticipant}
            </Link>
          ) : (
            <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
              {t.common.backHome}
            </Link>
          )}
        </ErrorPanel>
      </div>
    );
  }

  const view = query.data;
  const isOpen = view.circle.state === "OPEN";
  return (
    <div className="page">
      <div className="flex flex-wrap items-center gap-3">
        <StateBadge state={view.circle.state} />
        <Link href={paths.circle(locale, circleId)} className="link ml-auto font-semibold">
          {t.manage.toParticipant}
        </Link>
      </div>
      <h1 className="page-title mt-3 break-words">{view.circle.name}</h1>
      <p className="muted mt-1">{t.manage.title}</p>
      <p className="notice mt-4 text-sm">{t.manage.privacyNote}</p>

      <section className="section" aria-labelledby="participants-title">
        <h2 id="participants-title" className="section-title">
          {t.manage.participantsTitle}
        </h2>
        {shown ? <IssuedLinkPanel shown={shown} onDismiss={() => setShown(null)} /> : null}
        <ParticipantList
          circleId={circleId}
          state={view.circle.state}
          participants={view.participants}
          onChanged={query.reload}
          onIssued={setShown}
        />
        {isOpen ? (
          <div className="mt-6 rounded-xl border border-dashed border-line p-4">
            <h3 className="text-lg">{t.manage.inviteTitle}</h3>
            <p className="muted mb-4 mt-1 text-sm">{t.manage.inviteLead}</p>
            <IssueInviteForm
              circleId={circleId}
              onIssued={(s) => {
                setShown(s);
                query.reload();
              }}
            />
          </div>
        ) : null}
      </section>

      <Exclusions view={view} onChanged={query.reload} />
      <DrawPanel view={view} onChanged={query.reload} />
      <CircleSettings key={view.circle.state} circle={view.circle} onChanged={query.reload} />
      <DeleteCircle circle={view.circle} />
    </div>
  );
}
