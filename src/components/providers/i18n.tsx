"use client";

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import type { ErrorCode, Locale } from "@/contracts/santa";
import { fmt, plural, type Dictionary, type PluralForms } from "@/i18n";

type I18n = {
  locale: Locale;
  t: Dictionary;
  fmt: typeof fmt;
  plural: (forms: PluralForms, n: number) => string;
  errorText: (code: ErrorCode) => string;
  formatDate: (iso: string) => string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ locale, dictionary, children }: { locale: Locale; dictionary: Dictionary; children: ReactNode }) {
  const value = useMemo<I18n>(() => {
    const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
    return {
      locale,
      t: dictionary,
      fmt,
      plural: (forms, n) => plural(locale, forms, n),
      errorText: (code) => dictionary.errors[code] ?? dictionary.errors.INTERNAL,
      formatDate: (iso) => {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? iso : dateFormat.format(d);
      },
    };
  }, [locale, dictionary]);

  // Keep <html lang> in step on client-side navigations between locales.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
