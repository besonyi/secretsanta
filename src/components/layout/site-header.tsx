"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LOCALES, type Locale } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { paths, writeLocaleCookie } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { useSession } from "@/components/providers/session";
import { switchLocaleInPath } from "@/i18n/negotiate";

/** Six people in a circle; the filled one is you. */
export function CircleMark({ className }: { className?: string }) {
  const dots = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    return { cx: 12 + 8 * Math.cos(a), cy: 12 + 8 * Math.sin(a), you: i === 0 };
  });
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="8" fill="none" stroke="var(--brass)" strokeWidth="1" strokeDasharray="1.5 2.2" />
      {dots.map((d, i) => (
        <circle key={i} cx={d.cx.toFixed(2)} cy={d.cy.toFixed(2)} r={d.you ? 2.6 : 2} fill={d.you ? "var(--berry)" : "var(--ink)"} />
      ))}
    </svg>
  );
}

function LanguageSwitcher() {
  const { locale, t } = useI18n();
  const session = useSession();
  const router = useRouter();
  const [pending, setPending] = useState<Locale | null>(null);

  async function choose(next: Locale) {
    if (next === locale || pending) return;
    setPending(next);
    if (session.status === "signedIn") {
      const res = await api("updateMe", { body: { locale: next } });
      if (res.ok) session.signedIn(res.data);
    }
    writeLocaleCookie(next);
    router.push(`${switchLocaleInPath(window.location.pathname, next)}${window.location.search}`);
    setPending(null);
  }

  return (
    <div role="group" aria-label={t.header.language} className="flex rounded-lg border border-line bg-surface p-0.5">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          aria-label={`${l.toUpperCase()} — ${t.languages[l]}`}
          title={t.languages[l]}
          disabled={pending !== null}
          onClick={() => void choose(l)}
          className={`min-h-9 min-w-10 rounded-md px-2 text-sm font-semibold uppercase tracking-wide ${
            l === locale ? "bg-pine text-pine-ink" : "text-ink-soft hover:text-ink"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function SiteHeader() {
  const { locale, t, fmt } = useI18n();
  const session = useSession();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await session.signOut();
    setSigningOut(false);
    router.push(paths.home(locale));
  }

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <Link href={paths.home(locale)} aria-label={t.header.home} className="flex items-center gap-2 rounded-md">
          <CircleMark className="size-8" />
          <span className="font-display text-xl font-semibold tracking-tight">{t.common.appName}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {session.status === "signedIn" ? (
            <>
              <span className="sr-only">{fmt(t.header.signedInAs, { nickname: session.account.nickname })}</span>
              <span aria-hidden="true" className="hidden max-w-[10rem] truncate text-sm text-ink-soft sm:inline">
                {session.account.nickname}
              </span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => void signOut()} disabled={signingOut}>
                {signingOut ? t.header.signingOut : t.header.signOut}
              </button>
            </>
          ) : null}
          <LanguageSwitcher />
        </div>
      </div>
    </header>
  );
}
