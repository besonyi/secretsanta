"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { limits, type ErrorCode, type Exclusion, type Locale, type Operations } from "@/contracts/santa";
import { messages } from "@/i18n/messages";
import { useCircleView } from "./circle-view";
import { ErrorNotice, Frame } from "./frame";
import { request } from "./santa-api";

type OrganizerAction = "issueInvitation" | "revokeInvitation" | "updateExclusions" | "draw";

export function Organizer({ locale, circleId }: { locale: Locale; circleId: string }) {
  const t = messages[locale];
  const { view, loadError, refresh } = useCircleView("organizer", circleId);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [giverId, setGiverId] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [confirmDraw, setConfirmDraw] = useState(false);
  const drawButton = useRef<HTMLButtonElement>(null);
  const drawn = view?.circle.status === "DRAWN";
  const participants = view?.participants ?? [];
  const pending = participants.some(({ invitationStatus }) => invitationStatus === "PENDING");
  const tooFew = participants.filter(({ invitationStatus }) => invitationStatus === "ACCEPTED").length < 2;
  const participantChoices = participants.filter(({ invitationStatus }) => invitationStatus !== "REVOKED");
  const names = new Map(participants.map(({ id, name }) => [id, name]));
  const duplicateExclusion = view?.exclusions.some((pair) => pair.giverId === giverId && pair.recipientId === recipientId);
  const path = `/organizer/${encodeURIComponent(circleId)}`;

  async function mutate<K extends OrganizerAction>(action: K, input: Operations[K]["input"]) {
    setBusy(true);
    setError(null);
    setNotice("");
    const result = await request(action, input, circleId);
    if (result.ok || result.error.code === "ALREADY_DRAWN" || result.error.code === "PENDING_INVITATIONS") {
      await refresh();
    }
    if (!result.ok) setError(result.error.code);
    if (result.ok) setConfirmDraw(false);
    setBusy(false);
    return result;
  }

  async function reload() {
    setBusy(true);
    setNotice("");
    setError(null);
    setConfirmDraw(false);
    await refresh();
    setBusy(false);
  }

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) return setError("INVALID_INPUT");
    const result = await mutate("issueInvitation", { name });
    if (result.ok) {
      setInvite(`${window.location.origin}/${locale}/invite#${result.data.token}`);
      setCopyNotice("");
      form.reset();
    }
  }

  async function revoke(participantId: string) {
    const result = await mutate("revokeInvitation", { participantId });
    if (result.ok) setNotice(t.inviteRevoked);
  }

  async function addExclusion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view || !giverId || !recipientId || giverId === recipientId) return;
    const result = await mutate("updateExclusions", {
      exclusions: [...view.exclusions, { giverId, recipientId }],
    });
    if (result.ok) {
      setGiverId("");
      setRecipientId("");
      setNotice(t.exclusionAdded);
    }
  }

  async function removeExclusion(exclusion: Exclusion) {
    if (!view) return;
    const result = await mutate("updateExclusions", {
      exclusions: view.exclusions.filter((pair) =>
        pair.giverId !== exclusion.giverId || pair.recipientId !== exclusion.recipientId),
    });
    if (result.ok) setNotice(t.exclusionRemoved);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(invite);
      setCopyNotice(t.copied);
    } catch {
      setCopyNotice(t.copyFailed);
    }
  }

  return (
    <Frame locale={locale} path={path}>
      <Link className="secondary back-link" href={`/${locale}/organizer`}>{t.backToCircles}</Link>
      <div className="page-heading">
        <div>
          {view && <p className="eyebrow">{t.organizerTitle}</p>}
          <h1>{view?.circle.title ?? t.organizerTitle}</h1>
        </div>
        <button className="secondary" type="button" onClick={reload} disabled={busy || (!view && !loadError)}>{t.refresh}</button>
      </div>
      <ErrorNotice locale={locale} code={loadError} />
      {loadError === "UNAUTHORIZED" && <Link className="primary" href={`/${locale}`}>{t.logIn}</Link>}
      {!view && !loadError && <p role="status">{t.loading}</p>}
      {view && (
        <>
          <p className="session-note">{t.organizerParticipation}</p>
          <ErrorNotice locale={locale} code={error} />
          <p className="action-feedback" role="status">{busy ? t.saving : notice}</p>
          <div className="dashboard">
            <section className="card">
              <h2>{t.participants}</h2>
              {view.participants.length ? (
                <ul className="rows" role="list">
                  {view.participants.map(({ id, name, invitationStatus }) => (
                    <li key={id} className="list-row">
                      <span className="wrap">{name}</span>
                      <div className="row-actions">
                        <span className={invitationStatus === "ACCEPTED" ? "pill complete" : "pill"}>
                          {{ PENDING: t.pending, ACCEPTED: t.accepted, REVOKED: t.revoked }[invitationStatus]}
                        </span>
                        {!drawn && invitationStatus === "PENDING" && (
                          <button className="secondary" type="button" disabled={busy}
                            aria-label={`${t.revoke} ${name}`} onClick={() => revoke(id)}>{t.revoke}</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">{t.noParticipants}</p>}
              {!drawn && (
                <form className="form-stack" onSubmit={issue}>
                  <label htmlFor="participant-name">{t.participantName}</label>
                  <input id="participant-name" name="name" maxLength={limits.name} required />
                  <button className="primary" type="submit" disabled={busy}>{t.createInvitation}</button>
                </form>
              )}
              {!drawn && invite && (
                <div className="invite-link form-stack">
                  <label htmlFor="invitation-link">{t.invitationLink}</label>
                  <input id="invitation-link" value={invite} type="text" dir="ltr" readOnly
                    aria-describedby="share-invite" onFocus={(event) => event.currentTarget.select()} />
                  <p id="share-invite" className="muted small">{t.shareInvite}</p>
                  <button className="secondary" type="button" onClick={copy}>{t.copyLink}</button>
                  <p className="action-feedback" role="status">{copyNotice}</p>
                </div>
              )}
            </section>

            <section className="card">
              <h2>{t.exclusions}</h2>
              <p>{t.exclusionsIntro}</p>
              {view.exclusions.length ? (
                <ul className="rows" role="list">
                  {view.exclusions.map((pair) => (
                    <li className="list-row" key={`${pair.giverId}:${pair.recipientId}`}>
                      <span className="wrap">{names.get(pair.giverId)} → {names.get(pair.recipientId)}</span>
                      {!drawn && (
                        <button className="secondary" type="button" disabled={busy}
                          aria-label={`${t.remove} ${names.get(pair.giverId)} → ${names.get(pair.recipientId)}`}
                          onClick={() => removeExclusion(pair)}>{t.remove}</button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">{t.noExclusions}</p>}
              {!drawn && (
                <form className="form-stack" onSubmit={addExclusion}>
                  <label htmlFor="gift-giver">{t.giver}</label>
                  <select id="gift-giver" value={giverId} required
                    onChange={(event) => { setGiverId(event.target.value); setRecipientId(""); }}>
                    <option value="">{t.selectParticipant}</option>
                    {participantChoices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                  <label htmlFor="recipient">{t.recipient}</label>
                  <select id="recipient" value={recipientId} onChange={(event) => setRecipientId(event.target.value)}
                    required>
                    <option value="">{t.selectParticipant}</option>
                    {participantChoices.filter(({ id }) => id !== giverId)
                      .map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                  <button className="primary" type="submit"
                    disabled={busy || !giverId || !recipientId || duplicateExclusion}>{t.addExclusion}</button>
                </form>
              )}
            </section>

            <section className="card draw-card">
              <div className="section-heading">
                <h2>{t.drawTitle}</h2>
                <span className={drawn ? "pill complete" : "pill"}>{drawn ? t.drawn : t.open}</span>
              </div>
              {!drawn && (
                <>
                  <p>{t.drawIntro}</p>
                  {pending && <p className="notice">{t.drawPending}</p>}
                  {tooFew && <p className="muted">{t.drawTooFew}</p>}
                  <button ref={drawButton} className="primary" type="button" disabled={busy || tooFew}
                    aria-expanded={pending ? confirmDraw : undefined}
                    onClick={() => pending ? setConfirmDraw(!confirmDraw) : void mutate("draw", {})}>
                    {t.runDraw}
                  </button>
                  {pending && confirmDraw && !tooFew && (
                    <div className="form-stack notice">
                      <p>{t.drawConfirmPending}</p>
                      <div className="row-actions">
                        <button className="primary" type="button" disabled={busy}
                          onClick={() => mutate("draw", { closePending: true })}>{t.drawClosePending}</button>
                        <button className="secondary" type="button" disabled={busy} onClick={() => {
                          setConfirmDraw(false);
                          drawButton.current?.focus();
                        }}>{t.cancel}</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        </>
      )}
    </Frame>
  );
}
