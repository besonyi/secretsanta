import type { Metadata } from "next";
import { isLocale } from "@/contracts/santa";
import { getDictionary, type Dictionary } from "./index";

/** Builds `generateMetadata` that titles a page from the dictionary of its `[locale]` segment. */
export function titleFrom(pick: (t: Dictionary) => string) {
  return async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    return isLocale(locale) ? { title: pick(getDictionary(locale)) } : {};
  };
}
