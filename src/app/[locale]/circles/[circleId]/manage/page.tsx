import { Suspense } from "react";
import { OrganizerScreen } from "@/components/screens/organizer/organizer-screen";
import { PageLoading } from "@/components/ui/page-loading";
import { titleFrom } from "@/i18n/server";

export const generateMetadata = titleFrom((t) => t.manage.title);

export default function ManagePage({ params }: PageProps<"/[locale]/circles/[circleId]/manage">) {
  // `circleId` is only known per request: await it inside Suspense so the shell prerenders.
  return (
    <Suspense fallback={<PageLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/[locale]/circles/[circleId]/manage">, "params">) {
  const { circleId } = await params;
  return <OrganizerScreen key={circleId} circleId={circleId} />;
}
