import { signInRequest } from "@/contracts/santa";
import { signIn } from "@/server/auth";
import { parseBody, route } from "@/server/http";

export const POST = route(async (ctx) => signIn(ctx, await parseBody(ctx.req, signInRequest)));
