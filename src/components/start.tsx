"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { limits, organizerCredentials, type ErrorCode, type Locale, type Role } from "@/contracts/santa";
import { messages } from "@/i18n/messages";
import { ErrorNotice, Frame } from "./frame";
import { request } from "./santa-api";

function AccountForm({ locale, loginTitle, initialRegistering = false, onSuccess }: {
  locale: Locale; loginTitle: string; initialRegistering?: boolean; onSuccess: () => void;
}) {
  const t = messages[locale];
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [registering, setRegistering] = useState(initialRegistering);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    setError(null);
    setBusy(true);
    const result = await request(registering ? "registerOrganizer" : "loginOrganizer", { username, password });
    if (result.ok) {
      onSuccess();
      return;
    }
    setError(result.error.code);
    setBusy(false);
  }

  return (
    <>
      <h2>{registering ? t.createAccount : loginTitle}</h2>
      <form key={String(registering)} className="form-stack" method="post" onSubmit={authenticate}>
        <label htmlFor="organizer-username">{t.username}</label>
        <input id="organizer-username" name="username" autoComplete="username" autoCapitalize="none"
          spellCheck={false} minLength={organizerCredentials.usernameMin} maxLength={organizerCredentials.usernameMax}
          pattern="[A-Za-z0-9_.\-]+" aria-describedby={registering ? "username-hint" : undefined} required />
        {registering && <p id="username-hint" className="muted small">{t.usernameHint}</p>}
        <label htmlFor="organizer-password">{t.password}</label>
        <input id="organizer-password" name="password" type="password"
          autoComplete={registering ? "new-password" : "current-password"}
          minLength={registering ? organizerCredentials.passwordMin : undefined}
          maxLength={organizerCredentials.passwordMax}
          aria-describedby={registering ? "password-hint" : undefined} required />
        {registering && <p id="password-hint" className="muted small">{t.passwordHint}</p>}
        <ErrorNotice locale={locale} code={error} />
        <button className="primary" type="submit" disabled={busy}>
          {busy ? t.saving : registering ? t.register : t.logIn}
        </button>
      </form>
      <div className="form-stack">
        <button className="secondary" type="button" disabled={busy} onClick={() => {
          setRegistering(!registering);
          setError(null);
        }}>
          {registering ? t.backToLogin : t.createAccount}
        </button>
      </div>
    </>
  );
}

export function Home({ locale, role, linkParticipation }: { locale: Locale; role: Role; linkParticipation: boolean }) {
  const router = useRouter();
  const t = messages[locale];
  const circlesPath = `/${locale}/${role}`;
  const participant = role === "participant";

  useEffect(() => {
    if (linkParticipation) return;
    let current = true;
    void request(participant ? "listParticipantCircles" : "listCircles", undefined).then((result) => {
      if (current && result.ok) router.replace(circlesPath);
    });
    return () => { current = false; };
  }, [circlesPath, linkParticipation, participant, router]);

  return (
    <Frame locale={locale} path={participant ? `/?role=participant${linkParticipation ? "&link=1" : ""}` : ""}>
      <div className="home-grid">
        <section className="hero">
          <span className="hero-star" aria-hidden="true">✦</span>
          <h1>{t.homeTitle}</h1>
          <p>{t.homeIntro}</p>
        </section>
        <section className="card start-card">
          <div className="row-actions">
            <Link className={participant ? "secondary" : "primary"} href={`/${locale}`}
              aria-current={!participant ? "page" : undefined}>{t.organizerTitle}</Link>
            <Link className={participant ? "primary" : "secondary"} href={`/${locale}?role=participant`}
              aria-current={participant ? "page" : undefined}>{t.participantTitle}</Link>
          </div>
          {linkParticipation && <p>{t.linkParticipationHint}</p>}
          <AccountForm locale={locale} loginTitle={participant ? t.participantLogin : t.organizerLogin}
            onSuccess={() => router.replace(circlesPath)} />
        </section>
      </div>
    </Frame>
  );
}

export function Invite({ locale: initialLocale }: { locale: Locale }) {
  const [locale, setLocale] = useState(initialLocale);
  const [token, setToken] = useState<string>();
  const [signedIn, setSignedIn] = useState<boolean>();
  const [sessionError, setSessionError] = useState<ErrorCode | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const t = messages[locale];

  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (fragment) window.history.replaceState(null, "", window.location.pathname);
    // A URL fragment is available only in the browser, after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken((existing) => existing ?? fragment);
  }, []);

  useEffect(() => {
    if (!token) return;
    let current = true;
    void request("listParticipantCircles", undefined).then((result) => {
      if (!current) return;
      if (result.ok || result.error.code === "UNAUTHORIZED") setSignedIn(result.ok);
      else setSessionError(result.error.code);
    });
    return () => { current = false; };
  }, [token, attempt]);

  function changeLocale(next: Locale) {
    document.documentElement.lang = next;
    setLocale(next);
  }

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return setError("INVALID_INPUT");
    if (!token) return setError("INVALID_TOKEN");
    setError(null);
    setBusy(true);
    const result = await request("acceptInvitation", { token, name });
    if (result.ok) {
      router.replace(`/${locale}/participant/${encodeURIComponent(result.data.circleId)}`);
      return;
    }
    if (result.error.code === "UNAUTHORIZED") setSignedIn(false);
    setError(result.error.code);
    setBusy(false);
  }

  return (
    <Frame locale={locale} onLocaleChange={changeLocale}>
      <section className="card invite-card">
        <h1>{t.inviteTitle}</h1>
        {token === undefined ? <p role="status">{t.loading}</p> : !token ? (
          <ErrorNotice locale={locale} code="INVALID_TOKEN" />
        ) : sessionError ? (
          <>
            <ErrorNotice locale={locale} code={sessionError} />
            <button className="secondary" type="button" onClick={() => { setSessionError(null); setAttempt(attempt + 1); }}>{t.refresh}</button>
          </>
        ) : signedIn === undefined ? <p role="status">{t.loading}</p> : signedIn ? (
          <form className="form-stack" method="post" onSubmit={accept}>
            <p>{t.inviteIntro}</p>
            <label htmlFor="your-name">{t.yourName}</label>
            <input id="your-name" name="name" maxLength={limits.name} autoComplete="name" required />
            <ErrorNotice locale={locale} code={error} />
            <button className="primary" type="submit" disabled={busy}>{busy ? t.saving : t.acceptInvite}</button>
          </form>
        ) : (
          <>
            <p>{t.inviteAccount}</p>
            <ErrorNotice locale={locale} code={error} />
            <AccountForm locale={locale} loginTitle={t.participantLogin} initialRegistering
              onSuccess={() => { setError(null); setSignedIn(true); }} />
          </>
        )}
      </section>
    </Frame>
  );
}
