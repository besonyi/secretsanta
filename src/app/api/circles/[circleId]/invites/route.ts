import { issueInviteRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { parseBody, route } from "@/server/http";
import { issueInvite } from "@/server/invites";

export const POST = route<{ circleId: string }>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  const { label } = await parseBody(ctx.req, issueInviteRequest);
  return issueInvite(account.id, circleId, label);
});
