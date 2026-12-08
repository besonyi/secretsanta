import { updateInviteLabelRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { parseBody, route } from "@/server/http";
import { revokeInvite, updateInviteLabel } from "@/server/invites";

type P = { circleId: string; participantId: string };

export const PATCH = route<P>(async (ctx, { circleId, participantId }) => {
  const account = await requireAccount(ctx);
  const { label } = await parseBody(ctx.req, updateInviteLabelRequest);
  return updateInviteLabel(account.id, circleId, participantId, label);
});

export const DELETE = route<P>(async (ctx, { circleId, participantId }) =>
  revokeInvite((await requireAccount(ctx)).id, circleId, participantId),
);
