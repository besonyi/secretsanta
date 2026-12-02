"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { limits, type ErrorCode, type Locale, type Role } from "@/contracts/santa";
import { messages } from "@/i18n/messages";
import { useCircleView } from "./circle-view";
import { ErrorNotice, Frame } from "./frame";
import { request } from "./santa-api";

export function AccountCircles({ locale, role }: { locale: Locale; role: Role }) {
  const router = useRouter();
  const t = messages[locale];
  const participant = role === "participant";
  const { view, loadError, refresh } = useCircleView(participant ? "listParticipantCircles" : "listCircles");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/${locale}/${role}`;
  const loginPath = `/${locale}${participant ? "?role=participant" : ""}`;

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
    if (!title) return setError("INVALID_INPUT");
    setError(null);
    setBusy(true);
    const result = await request("createCircle", { title });
    if (result.ok) {
      router.push(`${path}/${encodeURIComponent(result.data.circleId)}`);
      return;
    }
    setError(result.error.code);
    setBusy(false);
  }

  async function logout() {
    setError(null);
    setBusy(true);
    const result = await request("logoutOrganizer", {});
    if (result.ok || result.error.code === "UNAUTHORIZED") {
      router.replace(loginPath);
      return;
    }
    setError(result.error.code);
    setBusy(false);
  }

  return (
    <Frame locale={locale} path={`/${role}`}>
      <div className="page-heading">
        <div>
          {view && <p className="eyebrow">{participant ? t.participantTitle : t.organizerTitle} · <span className="wrap">{view.username}</span></p>}
          <h1>{participant ? t.participantCircles : t.yourCircles}</h1>
        </div>
        {view && (
          <div className="row-actions">
            <Link className="secondary" href={`/${locale}/${participant ? "organizer" : "participant"}`}>
              {participant ? t.organizerTitle : t.participantCircles}
            </Link>
            <button className="secondary" type="button" disabled={busy} onClick={logout}>{t.logOut}</button>
          </div>
        )}
      </div>
      <ErrorNotice locale={locale} code={loadError ?? error} />
      {loadError === "UNAUTHORIZED" && <Link className="primary" href={loginPath}>{t.logIn}</Link>}
      {loadError && loadError !== "UNAUTHORIZED" &&
        <button className="secondary" type="button" onClick={refresh}>{t.refresh}</button>}
      {!view && !loadError && <p role="status">{t.loading}</p>}
      {view && (
        <div className={participant ? "dashboard participant-circles" : "dashboard"}>
          <section className="card">
            {view.circles.length ? (
              <ul className="rows" role="list">
                {view.circles.map((circle) => (
                  <li key={circle.id}>
                    <Link className="list-row circle-link" href={`${path}/${encodeURIComponent(circle.id)}`}>
                      <span className="wrap">{circle.title}</span>
                      <span className={circle.status === "DRAWN" ? "pill complete" : "pill"}>
                        {circle.status === "DRAWN" ? t.drawn : t.open}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">{participant ? t.noParticipantCircles : t.noCircles}</p>}
          </section>
          {!participant && <section className="card">
            <h2>{t.createTitle}</h2>
            <form className="form-stack" method="post" onSubmit={create}>
              <label htmlFor="circle-name">{t.circleName}</label>
              <input id="circle-name" name="title" type="text" maxLength={limits.title} required />
              <button className="primary" type="submit" disabled={busy}>{busy ? t.saving : t.createCircle}</button>
            </form>
          </section>}
        </div>
      )}
    </Frame>
  );
}
