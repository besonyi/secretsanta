import { signUpRequest } from "@/contracts/santa";
import { signUp } from "@/server/auth";
import { parseBody, route } from "@/server/http";

export const POST = route(async (ctx) => signUp(ctx, await parseBody(ctx.req, signUpRequest)));
