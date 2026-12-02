"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { limits, type ErrorCode, type Locale } from "@/contracts/santa";
import { messages } from "@/i18n/messages";
import { ErrorNotice, Frame } from "./frame";
import { request } from "./santa-api";

export function Home({ locale }: { locale: Locale }) {
  const router = useRouter();
  const t = messages[locale];
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
    if (!title) return setError("INVALID_INPUT");
    setError(null);
    setBusy(true);
    const result = await request("createCircle", { title });
    if (result.ok) {
      router.push(`/${locale}/organizer/${encodeURIComponent(result.data.circleId)}`);
      return;
    }
    setError(result.error.code);
    setBusy(false);
  }

  return (
    <Frame locale={locale}>
      <div className="home-grid">
        <section className="hero">
          <span className="hero-star" aria-hidden="true">✦</span>
          <h1>{t.homeTitle}</h1>
          <p>{t.homeIntro}</p>
        </section>
        <section className="card start-card">
          <h2>{t.createTitle}</h2>
          <form className="form-stack" method="post" onSubmit={create}>
            <label htmlFor="circle-name">{t.circleName}</label>
            <input id="circle-name" name="title" type="text" maxLength={limits.title} required />
            <ErrorNotice locale={locale} code={error} />
            <button className="primary" type="submit" disabled={busy}>{busy ? t.saving : t.createCircle}</button>
          </form>
        </section>
      </div>
    </Frame>
  );
}

export function Invite({ locale: initialLocale }: { locale: Locale }) {
  const [locale, setLocale] = useState(initialLocale);
  const [token, setToken] = useState<string>();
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
    setError(result.error.code);
    setBusy(false);
  }

  return (
    <Frame locale={locale} onLocaleChange={changeLocale}>
      <section className="card invite-card">
        <h1>{t.inviteTitle}</h1>
        <p>{t.inviteIntro}</p>
        {token === undefined ? <p role="status">{t.loading}</p> : token ? (
          <form className="form-stack" onSubmit={accept}>
            <label htmlFor="your-name">{t.yourName}</label>
            <input id="your-name" name="name" maxLength={limits.name} autoComplete="name" required />
            <ErrorNotice locale={locale} code={error} />
            <button className="primary" type="submit" disabled={busy}>{busy ? t.saving : t.acceptInvite}</button>
          </form>
        ) : <ErrorNotice locale={locale} code="INVALID_TOKEN" />}
      </section>
    </Frame>
  );
}
