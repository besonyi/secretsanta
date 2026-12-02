import type { Metadata } from "next";
import type { ReactNode } from "react";
import { parseLocale } from "@/i18n/messages";
import "../globals.css";

export const metadata: Metadata = {
  title: "SantaCircle",
  robots: { index: false, follow: false },
};

export default async function Layout({
  children, params,
}: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = parseLocale((await params).locale);
  return <html lang={locale}><body>{children}</body></html>;
}
