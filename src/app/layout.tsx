import type { Metadata, Viewport } from "next";
import { DEFAULT_LOCALE, LOCALES } from "@/contracts/santa";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SantaCircle", template: "%s · SantaCircle" },
  description: "SantaCircle",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#142620" },
  ],
};

/*
 * The root layout cannot read the `[locale]` segment, and reading cookies/headers here would
 * make every route dynamic. So <html lang> starts as the default and this first-party inline
 * script corrects it from the path before first paint; `I18nProvider` keeps it in step on
 * client navigations.
 */
const setLangScript = `(function(){var s=location.pathname.split("/")[1];if(${JSON.stringify(LOCALES)}.indexOf(s)>-1)document.documentElement.lang=s;})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={DEFAULT_LOCALE} suppressHydrationWarning className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: setLangScript }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
