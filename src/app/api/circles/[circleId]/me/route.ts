import { updateMyParticipantRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { updateMyParticipant } from "@/server/circles";
import { parseBody, route } from "@/server/http";

export const PATCH = route<{ circleId: string }>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  return updateMyParticipant(account.id, circleId, await parseBody(ctx.req, updateMyParticipantRequest));
});
