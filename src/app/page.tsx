import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LOCALE_COOKIE } from "@/contracts/santa";
import { pickLocale } from "@/i18n/negotiate";

// `/` is normally answered by src/proxy.ts with a 307; this page is only a fallback
// (with Cache Components its redirect is streamed: HTTP 200 + client-side redirect).
export const instant = false;

export default async function RootRedirect() {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const locale = pickLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerStore.get("accept-language"),
  });
  redirect(`/${locale}`);
}
