"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { limits, type ErrorCode, type Locale } from "@/contracts/santa";
import { messages } from "@/i18n/messages";
import { useCircleView } from "./circle-view";
import { ErrorNotice, Frame } from "./frame";
import { request } from "./santa-api";

export function Participant({ locale, circleId }: { locale: Locale; circleId: string }) {
  const t = messages[locale];
  const { view, loadError, refresh } = useCircleView("participant", circleId);
  const { view: account, loadError: accountError } = useCircleView("listParticipantCircles");
  const canLink = view && (accountError === "UNAUTHORIZED" ||
    (account && !account.circles.some((circle) => circle.id === circleId)));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wish = String(new FormData(event.currentTarget).get("wish") ?? "");
    setBusy(true);
    setSaved(false);
    setError(null);
    const result = await request("updateWish", { wish }, circleId);
    if (result.ok) {
      setSaved(true);
    } else {
      setError(result.error.code);
    }
    setBusy(false);
  }

  async function reload() {
    setBusy(true);
    setSaved(false);
    setError(null);
    await refresh();
    setBusy(false);
  }

  return (
    <Frame locale={locale} path={`/participant/${encodeURIComponent(circleId)}`}>
      <div className="row-actions back-link">
        <Link className="secondary" href={`/${locale}/participant`}>{t.participantCircles}</Link>
        {canLink &&
          <Link className="secondary" href={`/${locale}?role=participant&link=1`}>{t.linkParticipation}</Link>}
      </div>
      <div className="page-heading">
        <div>
          {view && <p className="eyebrow">{t.participantTitle}</p>}
          <h1>{view?.circle.title ?? t.participantTitle}</h1>
          {view && <p className="participant-name">{view.name}</p>}
        </div>
        <button className="secondary" type="button" onClick={reload} disabled={busy || (!view && !loadError)}>{t.refresh}</button>
      </div>
      <ErrorNotice locale={locale} code={loadError} />
      {!view && !loadError && <p role="status">{t.loading}</p>}
      {view && (
        <div className="dashboard participant-dashboard">
          <section className="card result-card">
            <div className="section-heading">
              <h2>{t.resultTitle}</h2>
              <span className={view.recipient ? "pill complete" : "pill"}>
                {view.circle.status === "DRAWN" ? t.drawn : t.open}
              </span>
            </div>
            {view.recipient ? (
              <>
                <p className="recipient-name" data-testid="recipient-name">{view.recipient.name}</p>
                <p className="wish-text" data-testid="recipient-wish">{view.recipient.wish || t.noWish}</p>
              </>
            ) : <p>{t.awaitingResult}</p>}
          </section>
          <section className="card">
            <form className="form-stack" onSubmit={save}>
              <h2><label htmlFor="your-wish">{t.yourWish}</label></h2>
              <p id="wish-intro">{t.wishIntro}</p>
              <textarea id="your-wish" name="wish" rows={4} defaultValue={view.wish}
                maxLength={limits.wish} aria-describedby="wish-intro" onChange={() => setSaved(false)} />
              <ErrorNotice locale={locale} code={error} />
              <button className="primary" type="submit" disabled={busy}>{busy ? t.saving : t.saveWish}</button>
              <p className="action-feedback" role="status">{saved ? t.wishSaved : ""}</p>
            </form>
          </section>
        </div>
      )}
    </Frame>
  );
}
