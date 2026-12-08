import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LOCALE_COOKIE } from "@/contracts/santa";
import { pickLocale } from "@/i18n/negotiate";

// `/` only redirects, so there is no static shell worth prerendering.
// Note: with Cache Components the (empty) shell is sent first, so this redirect is streamed
// (HTTP 200 + client-side redirect), not a 307. A real 307 needs `src/proxy.ts`.
export const instant = false;

export default async function RootRedirect() {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const locale = pickLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerStore.get("accept-language"),
  });
  redirect(`/${locale}`);
}
