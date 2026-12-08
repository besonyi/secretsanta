"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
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

/**
 * A button that opens a small panel below it. Closes on Escape (focus returns to the button),
 * on a tap outside, and when focus leaves the menu.
 */
function HeaderMenu({
  label,
  trigger,
  children,
}: {
  label: string;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="header-button"
      >
        {trigger}
      </button>
      <div id={panelId} hidden={!open} className="header-panel">
        {children(close)}
      </div>
    </div>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

function LanguageMenu() {
  const { locale, t } = useI18n();
  const session = useSession();
  const router = useRouter();
  const [pending, setPending] = useState<Locale | null>(null);

  async function choose(next: Locale, close: () => void) {
    if (next === locale) return close();
    if (pending) return;
    setPending(next);
    if (session.status === "signedIn") {
      const res = await api("updateMe", { body: { locale: next } });
      if (res.ok) session.signedIn(res.data);
    }
    writeLocaleCookie(next);
    close();
    router.push(`${switchLocaleInPath(window.location.pathname, next)}${window.location.search}`);
    setPending(null);
  }

  return (
    <HeaderMenu
      label={`${t.header.language}: ${t.languages[locale]}`}
      trigger={
        <>
          <span className="text-sm font-semibold uppercase tracking-wide">{locale}</span>
          <Chevron />
        </>
      }
    >
      {(close) => (
        <div role="group" aria-label={t.header.language} className="flex flex-col">
          {LOCALES.map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              aria-pressed={l === locale}
              aria-label={`${l.toUpperCase()} — ${t.languages[l]}`}
              disabled={pending !== null}
              onClick={() => void choose(l, close)}
              className="menu-item"
            >
              <span className="menu-code">{l}</span>
              <span>{t.languages[l]}</span>
            </button>
          ))}
        </div>
      )}
    </HeaderMenu>
  );
}

function AccountMenu({ nickname }: { nickname: string }) {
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
    <HeaderMenu
      label={t.header.account}
      trigger={
        <span aria-hidden="true" className="font-display grid size-8 place-items-center rounded-full bg-pine text-base font-semibold text-pine-ink">
          {nickname.slice(0, 1).toUpperCase()}
        </span>
      }
    >
      {() => (
        <div className="p-2">
          <p className="break-words px-2 pb-2 pt-1 text-sm text-ink-soft">{fmt(t.header.signedInAs, { nickname })}</p>
          <button type="button" className="btn btn-secondary w-full" onClick={() => void signOut()} disabled={signingOut}>
            {signingOut ? t.header.signingOut : t.header.signOut}
          </button>
        </div>
      )}
    </HeaderMenu>
  );
}

export function SiteHeader() {
  const { locale, t } = useI18n();
  const session = useSession();

  return (
    <header className="site-header">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-1.5">
        <Link href={paths.home(locale)} aria-label={t.header.home} className="flex min-h-11 min-w-0 items-center gap-2 rounded-md">
          <CircleMark className="size-8 shrink-0" />
          <span className="font-display truncate text-xl font-semibold tracking-tight">{t.common.appName}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <LanguageMenu />
          {session.status === "signedIn" ? <AccountMenu nickname={session.account.nickname} /> : null}
        </div>
      </div>
    </header>
  );
}
