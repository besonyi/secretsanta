"use client";

import Link from "next/link";
import { useApiQuery, useRedirectOnUnauthenticated } from "@/components/lib/hooks";
import { paths, SHARE_ANCHOR } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { ErrorPanel, Loading, StateBadge } from "@/components/ui/status";
import { DeleteCircle } from "./delete-circle";
import { DrawPanel } from "./draw";
import { Exclusions } from "./exclusions";
import { JoinLinkCard } from "./join-link";
import { ParticipantList } from "./participants";
import { CircleSettings } from "./settings";

/** Sticky, thumb-friendly jump links between the sections of a long screen. */
function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t.manage.sectionsNav} className="section-nav">
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`}>{item.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The organizer's screen. Built only from `OrganizerView`, which carries no assignments and no
 * wishlists — this screen must never show either.
 */
export function OrganizerScreen({ circleId }: { circleId: string }) {
  const { locale, t, errorText } = useI18n();
  const query = useApiQuery("organizerView", { circleId });
  const redirecting = useRedirectOnUnauthenticated(query.error);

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
  return (
    <div className="page">
      <div className="flex flex-wrap items-center gap-x-3">
        <StateBadge state={view.circle.state} />
        <Link href={paths.circle(locale, circleId)} className="link link-action ml-auto font-semibold">
          {t.manage.toParticipant}
        </Link>
      </div>
      <h1 className="page-title mt-1 break-words">{view.circle.name}</h1>
      <p className="muted mt-1">{t.manage.title}</p>

      <JoinLinkCard view={view} onChanged={query.reload} />

      <SectionNav
        items={[
          { id: SHARE_ANCHOR, label: t.manage.navLink },
          { id: "people", label: t.manage.navPeople },
          { id: "exclusions", label: t.manage.navExclusions },
          { id: "draw", label: t.manage.navDraw },
          { id: "settings", label: t.manage.navSettings },
        ]}
      />

      <section id="people" className="section scroll-mt-20" aria-labelledby="participants-title">
        <div className="flex items-baseline gap-2">
          <h2 id="participants-title" className="section-title">
            {t.manage.participantsTitle}
          </h2>
          <span className="badge">{view.participants.length}</span>
        </div>
        <ParticipantList
          circleId={circleId}
          circleName={view.circle.name}
          state={view.circle.state}
          participants={view.participants}
          onChanged={query.reload}
        />
      </section>

      <Exclusions view={view} onChanged={query.reload} />
      <DrawPanel view={view} onChanged={query.reload} />
      <p className="notice mt-6 text-sm">{t.manage.privacyNote}</p>
      <CircleSettings key={view.circle.state} circle={view.circle} onChanged={query.reload} />
      <DeleteCircle circle={view.circle} />
    </div>
  );
}
