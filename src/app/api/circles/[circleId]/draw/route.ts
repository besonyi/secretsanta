import { requireAccount } from "@/server/auth";
import { runDraw } from "@/server/draw";
import { route } from "@/server/http";

export const POST = route<{ circleId: string }>(async (ctx, { circleId }) => runDraw((await requireAccount(ctx)).id, circleId));
