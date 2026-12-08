import { requireAccount } from "@/server/auth";
import { participantView } from "@/server/circles";
import { route } from "@/server/http";

export const GET = route<{ circleId: string }>(async (ctx, { circleId }) =>
  participantView((await requireAccount(ctx)).id, circleId),
);
