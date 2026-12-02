import { Organizer } from "@/components/organizer";
import { parseLocale } from "@/i18n/messages";

export default async function Page({
  params,
}: { params: Promise<{ locale: string; circleId: string }> }) {
  const { locale, circleId } = await params;
  return <Organizer locale={parseLocale(locale)} circleId={circleId} />;
}
