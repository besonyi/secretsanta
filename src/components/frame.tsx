import type { ReactNode } from "react";
import { locales, type ErrorCode, type Locale } from "@/contracts/santa";
import { languageNames, messages } from "@/i18n/messages";

export function Frame({
  locale, path = "", onLocaleChange, children,
}: {
  locale: Locale;
  path?: string;
  onLocaleChange?: (locale: Locale) => void;
  children: ReactNode;
}) {
  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <a className="wordmark" href={`/${locale}`}>
            <span className="brand-mark" aria-hidden="true">✦</span>
            SantaCircle
          </a>
          <nav className="languages" aria-label={messages[locale].languages}>
            {locales.map((code) => onLocaleChange ? (
              <button key={code} type="button" lang={code} aria-label={languageNames[code]}
                aria-pressed={code === locale} onClick={() => onLocaleChange(code)}>
                {code.toUpperCase()}
              </button>
            ) : (
              <a key={code} lang={code} hrefLang={code} href={`/${code}${path}`}
                aria-label={languageNames[code]} aria-current={code === locale ? "page" : undefined}>
                {code.toUpperCase()}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main className="shell main-content">{children}</main>
    </>
  );
}

export function ErrorNotice({ locale, code }: { locale: Locale; code: ErrorCode | null }) {
  return code && <p className="notice error" role="alert">{messages[locale].errors[code]}</p>;
}
