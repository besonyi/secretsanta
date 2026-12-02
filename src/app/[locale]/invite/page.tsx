import { Invite } from "@/components/start";
import { parseLocale } from "@/i18n/messages";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <Invite locale={parseLocale((await params).locale)} />;
}
