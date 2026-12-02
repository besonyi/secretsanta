import { AccountCircles } from "@/components/account-circles";
import { parseLocale } from "@/i18n/messages";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <AccountCircles locale={parseLocale(locale)} role="participant" />;
}
