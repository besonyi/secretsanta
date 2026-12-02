import { Home } from "@/components/start";
import { parseLocale } from "@/i18n/messages";

export default async function Page({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ role?: string | string[] }>;
}) {
  const [{ locale }, { role }] = await Promise.all([params, searchParams]);
  return <Home locale={parseLocale(locale)} role={role === "participant" ? "participant" : "organizer"} />;
}
