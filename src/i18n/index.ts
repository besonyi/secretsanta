import type { Locale } from "@/contracts/santa";
import { en } from "./en";
import { ro } from "./ro";
import { ru, type Dictionary, type PluralForms } from "./ru";

export type { Dictionary, PluralForms };

export const dictionaries: Record<Locale, Dictionary> = { ru, ro, en };

export const getDictionary = (locale: Locale): Dictionary => dictionaries[locale];

/** Fills `{name}` placeholders. Unknown placeholders are left as they are. */
export function fmt(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

/** Picks the plural form for `n` in `locale` and fills `{n}`. */
export function plural(locale: Locale, forms: PluralForms, n: number): string {
  const category = new Intl.PluralRules(locale).select(n);
  const template = category in forms ? forms[category as keyof PluralForms] : forms.other;
  return fmt(template, { n });
}
