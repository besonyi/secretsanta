import { Suspense } from "react";
import { ParticipantScreen } from "@/components/screens/participant";
import { PageLoading } from "@/components/ui/page-loading";

export default function CirclePage({ params }: PageProps<"/[locale]/circles/[circleId]">) {
  // `circleId` is only known per request: await it inside Suspense so the shell prerenders.
  return (
    <Suspense fallback={<PageLoading />}>
      <Screen params={params} />
    </Suspense>
  );
}

async function Screen({ params }: Pick<PageProps<"/[locale]/circles/[circleId]">, "params">) {
  const { circleId } = await params;
  return <ParticipantScreen key={circleId} circleId={circleId} />;
}
