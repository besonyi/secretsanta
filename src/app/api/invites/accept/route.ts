import { acceptInviteRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { clientIp, parseBody, route } from "@/server/http";
import { acceptInvite } from "@/server/invites";

export const POST = route(async (ctx) => {
  const account = await requireAccount(ctx);
  return acceptInvite(account.id, clientIp(ctx.req), await parseBody(ctx.req, acceptInviteRequest));
});
