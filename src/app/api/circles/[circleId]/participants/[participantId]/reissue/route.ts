import { requireAccount } from "@/server/auth";
import { route } from "@/server/http";
import { reissueInvite } from "@/server/invites";

export const POST = route<{ circleId: string; participantId: string }>(async (ctx, { circleId, participantId }) =>
  reissueInvite((await requireAccount(ctx)).id, circleId, participantId),
);
