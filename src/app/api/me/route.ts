import { updateMeRequest } from "@/contracts/santa";
import { authenticate, requireAccount, updateLocale } from "@/server/auth";
import { parseBody, route } from "@/server/http";

export const GET = route(async (ctx) => (await authenticate(ctx))?.account ?? null);

export const PATCH = route(async (ctx) => {
  const account = await requireAccount(ctx);
  const { locale } = await parseBody(ctx.req, updateMeRequest);
  return updateLocale(ctx, account.id, locale);
});
