import { updateCircleRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { deleteCircle, updateCircle } from "@/server/circles";
import { parseBody, route } from "@/server/http";

type P = { circleId: string };

export const PATCH = route<P>(async (ctx, { circleId }) => {
  const account = await requireAccount(ctx);
  return updateCircle(account.id, circleId, await parseBody(ctx.req, updateCircleRequest));
});

export const DELETE = route<P>(async (ctx, { circleId }) => deleteCircle((await requireAccount(ctx)).id, circleId));
