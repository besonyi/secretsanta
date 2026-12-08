import { requireAccount } from "@/server/auth";
import { route } from "@/server/http";
import { createRestoreLink } from "@/server/participants";

export const POST = route<{ circleId: string; participantId: string }>(async (ctx, { circleId, participantId }) =>
  createRestoreLink((await requireAccount(ctx)).id, circleId, participantId),
);
