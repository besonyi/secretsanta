import { createCircleRequest } from "@/contracts/santa";
import { requireAccount } from "@/server/auth";
import { createCircle, listCircles } from "@/server/circles";
import { parseBody, route } from "@/server/http";

export const GET = route(async (ctx) => listCircles((await requireAccount(ctx)).id));

export const POST = route(async (ctx) => {
  const account = await requireAccount(ctx);
  return createCircle(account.id, await parseBody(ctx.req, createCircleRequest));
});
