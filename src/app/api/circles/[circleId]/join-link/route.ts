import { updateJoinLinkRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { parseBody, route } from "@/server/http";
import { updateJoinLink } from "@/server/participants";

export const PATCH = route<{ circleId: string }>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  return updateJoinLink(account.id, circleId, await parseBody(ctx.req, updateJoinLinkRequest));
});
