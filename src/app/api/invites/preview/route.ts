import { invitePreviewRequest } from "@/contracts/santa";
import { clientIp, parseBody, route } from "@/server/http";
import { previewInvite } from "@/server/invites";

export const POST = route(async (ctx) => {
  const { token } = await parseBody(ctx.req, invitePreviewRequest);
  return previewInvite(clientIp(ctx.req), token);
});
