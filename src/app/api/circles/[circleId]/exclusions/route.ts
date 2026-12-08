import { exclusionRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { addExclusion, removeExclusion } from "@/server/exclusions";
import { parseBody, route } from "@/server/http";

type P = { circleId: string };

export const POST = route<P>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  return addExclusion(account.id, circleId, await parseBody(ctx.req, exclusionRequest));
});

export const DELETE = route<P>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  return removeExclusion(account.id, circleId, await parseBody(ctx.req, exclusionRequest));
});
