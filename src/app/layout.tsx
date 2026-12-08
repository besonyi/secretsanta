import type { Metadata, Viewport } from "next";
import { DEFAULT_LOCALE, LOCALES } from "@/contracts/santa";
import "./globals.css";

/*
 * A plain title here: the `[locale]` layout sets the localized default and the
 * "%s · SantaCircle" template for pages. (A template here would also wrap the locale layout's
 * default, giving "SantaCircle — … · SantaCircle".)
 */
export const metadata: Metadata = {
  title: "SantaCircle",
  applicationName: "SantaCircle",
  description: "SantaCircle",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
  formatDetection: { telephone: false },
  appleWebApp: { capable: true, title: "SantaCircle", statusBarStyle: "default" },
};

/* Theme colours match the header surface in each scheme; `viewport-fit=cover` lets the app use
   the whole screen on notched phones, with `env(safe-area-inset-*)` padding in the CSS. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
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
