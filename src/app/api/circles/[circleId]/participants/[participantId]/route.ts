import { requireAccount } from "@/server/auth";
import { route } from "@/server/http";
import { removeParticipant } from "@/server/participants";

type P = { circleId: string; participantId: string };

export const DELETE = route<P>(async (ctx, { circleId, participantId }) =>
  removeParticipant((await requireAccount(ctx)).id, circleId, participantId),
);
