"use client";

import Link from "next/link";
import { useApiQuery, useRedirectOnUnauthenticated } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { useSession } from "@/components/providers/session";
import { ErrorPanel, Loading, StateBadge } from "@/components/ui/status";

function Landing() {
  const { locale, t } = useI18n();
  return (
    <div className="page">
      <h1 className="page-title mt-6">{t.landing.title}</h1>
      <p className="lead mt-4">{t.landing.lead}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={paths.signUp(locale)} className="btn btn-primary">
          {t.landing.signUp}
        </Link>
        <Link href={paths.signIn(locale)} className="btn btn-secondary">
          {t.landing.signIn}
        </Link>
      </div>
      <section className="section" aria-labelledby="how">
        <h2 id="how" className="section-title">
          {t.landing.stepsTitle}
        </h2>
        <ol className="space-y-4">
          {[t.landing.step1, t.landing.step2, t.landing.step3].map((step, i) => (
            <li key={i} className="flex gap-4">
              <span
                aria-hidden="true"
                className="font-display grid size-9 shrink-0 place-items-center rounded-full border-2 border-brass text-lg font-semibold"
              >
                {i + 1}
              </span>
              <p className="pt-1">{step}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function MyCircles() {
  const { locale, t, fmt, errorText } = useI18n();
  const query = useApiQuery("listCircles", undefined);
  const redirecting = useRedirectOnUnauthenticated(query.error);

  return (
    <div className="page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="page-title">{t.circles.title}</h1>
        <Link href={paths.newCircle(locale)} className="btn btn-primary">
          {t.circles.create}
        </Link>
      </div>

      {query.status === "loading" || redirecting ? (
        <Loading label={redirecting ? t.misc.redirecting : undefined} />
      ) : query.status === "error" ? (
        <ErrorPanel message={errorText(query.error.code)} onRetry={query.reload} />
      ) : query.data.length === 0 ? (
        <div className="notice mt-8">
          <p className="font-semibold">{t.circles.empty}</p>
          <p className="muted mt-1">{t.circles.emptyHint}</p>
        </div>
      ) : (
        <ul className="mt-8 space-y-3">
          {query.data.map((c) => (
            <li key={c.id}>
              <Link href={paths.circle(locale, c.id)} className="tag">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="font-display text-xl font-semibold">{c.name}</span>
                  <StateBadge state={c.state} />
                </span>
                <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-ink-soft">
                  <span className={c.isOrganizer ? "font-semibold text-ink" : undefined}>
                    {c.isOrganizer ? t.roles.organizer : t.roles.participant}
                  </span>
                  <span>{fmt(t.circles.youAre, { name: c.displayName })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HomeScreen() {
  const session = useSession();
  const { errorText } = useI18n();
  if (session.status === "loading") return <div className="page"><Loading /></div>;
  if (session.status === "error")
    return (
      <div className="page">
        <ErrorPanel message={errorText(session.code)} onRetry={session.refresh} />
      </div>
    );
  if (session.status === "signedOut") return <Landing />;
  return <MyCircles />;
}
