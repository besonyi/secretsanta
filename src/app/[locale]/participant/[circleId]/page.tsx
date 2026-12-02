import { Participant } from "@/components/participant";
import { parseLocale } from "@/i18n/messages";

export default async function Page({
  params,
}: { params: Promise<{ locale: string; circleId: string }> }) {
  const { locale, circleId } = await params;
  return <Participant locale={parseLocale(locale)} circleId={circleId} />;
}
