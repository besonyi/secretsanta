import { OrganizerCircles } from "@/components/organizer-circles";
import { parseLocale } from "@/i18n/messages";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <OrganizerCircles locale={parseLocale(locale)} />;
}
